import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import {
  errorResponse,
  NO_STORE,
  readSessions,
  resolveActor,
  type RequestSessions,
} from "@/lib/apiSession";
import { createSupabaseServerClient, isSupabaseServerConfigured } from "@/lib/supabase/server";
import {
  getOrganizerWorkspaceSnapshot,
  getParticipantWorkspaceSnapshot,
  readWorkspace,
} from "@/lib/serverStore";
import { verifySameOrigin } from "@/lib/security";
import {
  PARTICIPANT_COOKIE_NAME,
  ROLE_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  endSessions,
  readCookieValue,
} from "@/lib/sessions";

export const dynamic = "force-dynamic";

type Role = "organizer" | "participant";

function toRole(value: string | null | undefined): Role | null {
  return value === "organizer" || value === "participant" ? value : null;
}

/** The account behind a session cookie, with the data that role may see. */
function describeSession(role: Role, sessions: RequestSessions) {
  const { organizer, participant } = resolveActor(sessions);
  if (role === "organizer" && organizer) {
    return {
      role,
      user: { id: organizer.id, email: organizer.email, name: organizer.name },
      organizer,
      organizerWorkspace: getOrganizerWorkspaceSnapshot(organizer.id),
    };
  }
  if (role === "participant" && participant) {
    return {
      role,
      user: { id: participant.id, email: participant.email, name: participant.name },
      participant,
      ...getParticipantWorkspaceSnapshot(participant.id, participant.email),
    };
  }
  return null;
}

export async function GET(request: Request) {
  try {
    const requested = toRole(new URL(request.url).searchParams.get("role"));
    const preferred = requested || toRole(readCookieValue(ROLE_COOKIE_NAME, request));
    const sessions = await readSessions(request);
    const mode = isSupabaseServerConfigured() ? "supabase" : "local-first";

    const order: Role[] = requested
      ? [requested]
      : preferred === "participant"
      ? ["participant", "organizer"]
      : ["organizer", "participant"];
    if (order.some((role) => sessions[role])) {
      const found = await readWorkspace(() => {
        for (const role of order) {
          const session = describeSession(role, sessions);
          if (session) return session;
        }
        return null;
      });
      if (found) {
        return NextResponse.json({ mode, authenticated: true, ...found }, { headers: NO_STORE });
      }
    }

    return NextResponse.json({ mode, authenticated: false, user: null }, { headers: NO_STORE });
  } catch (error) {
    return errorResponse(error, "Invalid request.");
  }
}

export async function DELETE(request: Request) {
  if (!verifySameOrigin(request)) {
    return NextResponse.json(
      { ok: false, error: "Invalid request origin." },
      { status: 403 }
    );
  }
  try {
    // The login itself ends, not only the cookie, so a copied cookie is worthless too.
    for (const session of Object.values(await readSessions(request))) {
      if (session) {
        await endSessions({ personId: session.personId, sessionId: session.id, reason: "signed_out" });
      }
    }
  } catch (error) {
    return errorResponse(error, "Invalid request.");
  }
  try {
    const supabase = await createSupabaseServerClient();
    await supabase?.auth.signOut();
  } catch {
    // The cookies are cleared below either way.
  }
  const response = NextResponse.json({ ok: true }, { headers: NO_STORE });
  for (const name of [SESSION_COOKIE_NAME, PARTICIPANT_COOKIE_NAME, ROLE_COOKIE_NAME]) {
    response.cookies.delete(name);
  }
  try {
    for (const c of (await cookies()).getAll()) {
      if (c.name.startsWith("sb-")) response.cookies.delete(c.name);
    }
  } catch {
    // Non-cookie test context
  }
  return response;
}
