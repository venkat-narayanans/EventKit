import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  ensureServerWorkspaceHydrated,
  flushServerWorkspaceToRemote,
  getOrganizerWorkspaceSnapshot,
  getParticipantWorkspaceSnapshot,
  getServerOrganizerByIdentity,
  getServerWorkspace,
  upsertOAuthServerOrganizer,
  upsertOAuthServerParticipant,
} from "@/lib/serverStore";
import { verifySameOrigin } from "@/lib/security";
import {
  getSessionCookieOptions,
  readVerifiedCookieSession,
  SESSION_COOKIE_NAME,
  signSessionToken,
} from "@/lib/serverSecurity";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const queryRole = searchParams.get("role");
  const cookieStore = cookies();
  const cookieRole = cookieStore.get("festra_auth_role")?.value;
  const cookieSession = readVerifiedCookieSession();

  const supabase = createSupabaseServerClient();
  let sbUser: {
    id: string;
    email?: string;
    user_metadata?: Record<string, string | undefined>;
    app_metadata?: Record<string, string | undefined>;
  } | null = null;

  if (supabase) {
    const { data, error } = await supabase.auth.getUser();
    if (!error && data.user?.email) {
      sbUser = {
        id: data.user.id,
        email: data.user.email,
        user_metadata: (data.user.user_metadata || {}) as Record<string, string | undefined>,
        app_metadata: (data.user.app_metadata || {}) as Record<string, string | undefined>,
      };
    }
  }

  // Fallback to verified HMAC session cookie when Supabase SSR cookie is absent (e.g. direct email login)
  if (!sbUser?.email && cookieSession) {
    await ensureServerWorkspaceHydrated();
    const role = cookieSession.role;
    if (role === "participant") {
      const part = getServerWorkspace().participants.find(
        (p) =>
          p.id === cookieSession.userId ||
          p.email.toLowerCase() === cookieSession.email.toLowerCase()
      );
      if (part) {
        const { password, ...safePart } = part;
        const ws = getParticipantWorkspaceSnapshot(part.id, part.email);
        return NextResponse.json(
          {
            mode: supabase ? "supabase" : "local-first",
            authenticated: true,
            role: "participant",
            user: { id: part.id, email: part.email, name: part.name },
            participant: {
              ...safePart,
              passwordConfigured: Boolean(part.passwordConfigured ?? password),
            },
            teams: ws.teams,
            submissions: ws.submissions,
          },
          { headers: { "Cache-Control": "no-store, max-age=0" } }
        );
      }
    } else {
      const organizer = getServerOrganizerByIdentity({
        organizerId: cookieSession.userId,
        email: cookieSession.email,
      });
      if (organizer && !(organizer.accountRole === "volunteer" && organizer.active === false)) {
        return NextResponse.json(
          {
            mode: supabase ? "supabase" : "local-first",
            authenticated: true,
            role: "organizer",
            user: { id: organizer.id, email: organizer.email, name: organizer.name },
            organizer,
            organizerWorkspace: getOrganizerWorkspaceSnapshot(organizer.id),
          },
          { headers: { "Cache-Control": "no-store, max-age=0" } }
        );
      }
    }
  }

  if (!supabase && !sbUser) {
    return NextResponse.json(
      { mode: "local-first", authenticated: false, user: null },
      { headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  }

  if (!sbUser?.email) {
    return NextResponse.json(
      { mode: "supabase", authenticated: false, user: null },
      { headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  }

  const meta = sbUser.user_metadata || {};
  const role: "organizer" | "participant" =
    queryRole === "participant" ||
    (!queryRole && cookieRole === "participant") ||
    (!queryRole && !cookieRole && meta.festra_role === "participant")
      ? "participant"
      : "organizer";

  await ensureServerWorkspaceHydrated();
  const displayName = meta.full_name || meta.name || sbUser.email.split("@")[0];

  if (role === "participant") {
    const ws = upsertOAuthServerParticipant({
      email: sbUser.email,
      name: displayName,
      college: meta.institution || meta.college,
      supabaseUserId: sbUser.id,
    });
    await flushServerWorkspaceToRemote();

    const response = NextResponse.json(
      {
        mode: "supabase",
        authenticated: true,
        role: "participant",
        user: { id: sbUser.id, email: sbUser.email, name: displayName },
        participant: ws.participant,
        teams: ws.teams,
        submissions: ws.submissions,
      },
      { headers: { "Cache-Control": "no-store, max-age=0" } }
    );
    response.cookies.set(
      SESSION_COOKIE_NAME,
      signSessionToken({
        userId: ws.participant.id,
        email: ws.participant.email,
        role: "participant",
      }),
      getSessionCookieOptions()
    );
    return response;
  }

  const organizer = upsertOAuthServerOrganizer({
    email: sbUser.email,
    name: displayName,
    institution: meta.institution,
    supabaseUserId: sbUser.id,
    authProvider:
      sbUser.app_metadata?.provider === "google" ? "google" : "email",
  });
  await flushServerWorkspaceToRemote();
  const organizerWorkspace = getOrganizerWorkspaceSnapshot(organizer.id);

  const response = NextResponse.json(
    {
      mode: "supabase",
      authenticated: true,
      role: "organizer",
      user: { id: sbUser.id, email: sbUser.email, name: displayName },
      organizer,
      organizerWorkspace,
    },
    { headers: { "Cache-Control": "no-store, max-age=0" } }
  );
  response.cookies.set(
    SESSION_COOKIE_NAME,
    signSessionToken({
      userId: organizer.id,
      email: organizer.email,
      role: "organizer",
    }),
    getSessionCookieOptions()
  );
  return response;
}

export async function DELETE(request: Request) {
  if (!verifySameOrigin(request)) {
    return NextResponse.json(
      { ok: false, error: "Invalid request origin." },
      { status: 403 }
    );
  }
  const supabase = createSupabaseServerClient();
  if (supabase) {
    try {
      await supabase.auth.signOut();
    } catch {
      // Ignore signOut failures when clearing cookies
    }
  }
  const response = NextResponse.json(
    { ok: true },
    { headers: { "Cache-Control": "no-store, max-age=0" } }
  );
  response.cookies.delete(SESSION_COOKIE_NAME);
  response.cookies.delete("festra_auth_role");
  try {
    const cookieStore = cookies();
    for (const c of cookieStore.getAll()) {
      if (c.name.startsWith("sb-")) {
        response.cookies.delete(c.name);
      }
    }
  } catch {
    // Non-cookie test context
  }
  return response;
}
