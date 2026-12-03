import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { verifySameOrigin } from "@/lib/security";
import {
  ensureServerWorkspaceHydrated,
  flushServerWorkspaceToRemote,
  getOrganizerWorkspaceSnapshot,
  upsertOAuthServerOrganizer,
  upsertOAuthServerParticipant,
} from "@/lib/serverStore";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const supabase = createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json({
      mode: "local-first",
      authenticated: false,
      user: null,
    });
  }

  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user?.email) {
    return NextResponse.json(
      {
        mode: "supabase",
        authenticated: false,
        user: null,
      },
      { headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  }

  const { searchParams } = new URL(request.url);
  const cookieStore = cookies();
  const cookieRole = cookieStore.get("festra_auth_role")?.value;
  const queryRole = searchParams.get("role");
  const meta = (data.user.user_metadata || {}) as Record<string, string | undefined>;
  const role: "organizer" | "participant" =
    queryRole === "participant" ||
    (!queryRole && cookieRole === "participant") ||
    (!queryRole && !cookieRole && meta.festra_role === "participant")
      ? "participant"
      : "organizer";

  await ensureServerWorkspaceHydrated();
  const displayName = meta.full_name || meta.name || data.user.email.split("@")[0];

  if (role === "participant") {
    const ws = upsertOAuthServerParticipant({
      email: data.user.email,
      name: displayName,
      college: meta.institution || meta.college,
      supabaseUserId: data.user.id,
    });
    await flushServerWorkspaceToRemote();
    return NextResponse.json(
      {
        mode: "supabase",
        authenticated: true,
        role: "participant",
        user: {
          id: data.user.id,
          email: data.user.email,
          name: displayName,
        },
        participant: ws.participant,
        teams: ws.teams,
        submissions: ws.submissions,
      },
      { headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  }

  const organizer = upsertOAuthServerOrganizer({
    email: data.user.email,
    name: displayName,
    institution: meta.institution,
    supabaseUserId: data.user.id,
    authProvider:
      data.user.app_metadata?.provider === "google" ? "google" : "email",
  });
  await flushServerWorkspaceToRemote();
  const organizerWorkspace = getOrganizerWorkspaceSnapshot(organizer.id);

  return NextResponse.json(
    {
      mode: "supabase",
      authenticated: true,
      role: "organizer",
      user: {
        id: data.user.id,
        email: data.user.email,
        name: displayName,
      },
      organizer,
      organizerWorkspace,
    },
    { headers: { "Cache-Control": "no-store, max-age=0" } }
  );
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
  const response = NextResponse.json({ ok: true });
  response.cookies.delete("festra_auth_role");
  return response;
}
