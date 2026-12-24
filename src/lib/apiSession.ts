import { NextResponse } from "next/server";
import { endSessions, findSessions, isFresh, setSessionCookie, startSession, type Session } from "./sessions";
import {
  getServerOrganizerByIdentity,
  getServerParticipantByIdentity,
} from "./serverStore";
import { auditSecurityEvent } from "./serverSecurity";
import { isSignInRevoked } from "./accountSettings";
import type { WorkspaceActor } from "./workspaceActions";
import { WorkspaceConflictError, WorkspaceStorageError } from "./workspaceDb";

export interface RequestSessions {
  organizer: Session | null;
  participant: Session | null;
}

/** Who is signed in here. An ended login or a suspended person counts as signed out. */
export function readSessions(request: Request): Promise<RequestSessions> {
  return findSessions(request, ["organizer", "participant"]);
}

const isRevoked = (
  role: "organizer" | "participant",
  session: { userId: string; email: string; iat: number }
) => isSignInRevoked(role, { id: session.userId, email: session.email, at: session.iat });

/** Looks up the accounts behind the cookies. Call it inside a workspace transaction. */
export function resolveActor(sessions: RequestSessions): WorkspaceActor {
  const organizer =
    sessions.organizer &&
    !isRevoked("organizer", sessions.organizer)
    ? getServerOrganizerByIdentity({
        organizerId: sessions.organizer.userId,
        email: sessions.organizer.email,
      })
    : null;
  return {
    organizer:
      organizer?.accountRole === "volunteer" && organizer.active === false ? null : organizer,
    participant:
      sessions.participant &&
      !isRevoked("participant", sessions.participant)
      ? getServerParticipantByIdentity({
          participantId: sessions.participant.userId,
          email: sessions.participant.email,
        })
      : null,
  };
}

/**
 * Gives this browser a new login and ends the one it had. Returns false for a
 * suspended person, who must not get in.
 */
export async function signIn(
  request: Request,
  response: NextResponse,
  account: { id: string; email: string },
  kind: "organizer" | "participant",
  options: { previous?: Session | null; provedEmail?: boolean; googleId?: string } = {}
): Promise<boolean> {
  const { previous } = options;
  const isSamePerson = previous?.email === account.email.toLowerCase();
  const started = await startSession(request, {
    kind,
    email: account.email,
    accountId: account.id,
    provedEmail: options.provedEmail || (isSamePerson && isFresh(previous)),
    googleId: options.googleId,
  });
  if (!started.ok) return false;
  if (previous) {
    await endSessions({ personId: previous.personId, sessionId: previous.id, reason: "replaced" });
  }
  setSessionCookie(response, kind, started.token);
  return true;
}

export const SUSPENDED = "This account is suspended. Please contact support.";

export const NO_STORE = { "Cache-Control": "no-store, max-age=0" };

/** One answer for every route when saving or reading failed. Never pretends it worked. */
export function errorResponse(error: unknown, badRequest: string): NextResponse {
  if (error instanceof WorkspaceStorageError || error instanceof WorkspaceConflictError) {
    return NextResponse.json(
      { ok: false, retry: true, error: error.message },
      { status: 503, headers: { ...NO_STORE, "Retry-After": "3" } }
    );
  }
  if (error instanceof SyntaxError) {
    return NextResponse.json({ ok: false, error: badRequest }, { status: 400 });
  }
  console.error("[API_ERROR]", error);
  // Only the kind of error. A message can hold what someone typed.
  auditSecurityEvent("server_error", { kind: (error as Error)?.name || "unknown" });
  return NextResponse.json(
    { ok: false, retry: true, error: "Something went wrong on the server. Please try again." },
    { status: 500, headers: NO_STORE }
  );
}
