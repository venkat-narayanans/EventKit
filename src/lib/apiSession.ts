import { NextResponse } from "next/server";
import { readVerifiedCookieSession } from "./serverSecurity";
import {
  getServerOrganizerByIdentity,
  getServerParticipantByIdentity,
} from "./serverStore";
import { isSignInRevoked } from "./accountSettings";
import type { WorkspaceActor } from "./workspaceActions";
import { WorkspaceConflictError, WorkspaceStorageError } from "./workspaceDb";

export interface RequestSessions {
  organizer: ReturnType<typeof readVerifiedCookieSession>;
  participant: ReturnType<typeof readVerifiedCookieSession>;
}

export function readSessions(request: Request): RequestSessions {
  return {
    organizer: readVerifiedCookieSession("organizer", request),
    participant: readVerifiedCookieSession("participant", request),
  };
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
  return NextResponse.json(
    { ok: false, retry: true, error: "Something went wrong on the server. Please try again." },
    { status: 500, headers: NO_STORE }
  );
}
