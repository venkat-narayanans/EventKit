import { NextResponse } from "next/server";
import { errorResponse, NO_STORE, readSessions, resolveActor } from "@/lib/apiSession";
import { isAdmitted, isTeamLocked } from "@/lib/eventStage";
import { hasPassed } from "@/lib/eventTime";
import { newId } from "@/lib/ids";
import { canJudgeAccessTeam } from "@/lib/judgingAccess";
import { getWorkspaceOwnerId, isJudgeOnly } from "@/lib/permissions";
import { linkTo, MAX_FILE_BYTES, MAX_FILES_PER_TEAM, readLocalFile, realFileType, saveFile } from "@/lib/privateFiles";
import { getClientIp, stripControlChars, verifySameOrigin } from "@/lib/security";
import { auditSecurityEvent } from "@/lib/serverSecurity";
import {
  getServerWorkspace,
  isPublic,
  participantOwnsTeam,
  readWorkspace,
  runWorkspaceTransaction,
  saveState,
  ticketProvesTeam,
} from "@/lib/serverStore";
import { checkSharedRateLimit } from "@/lib/sharedRateLimit";
import { readSettings } from "@/lib/siteSettings";
import { getSupabaseAdminClient } from "@/lib/workspaceDb";
import { checkStaffAccess } from "@/lib/workspaceActions";
import type { StoredFile } from "@/types";

export const dynamic = "force-dynamic";

const refuse = (status: number, error: string) => NextResponse.json({ ok: false, error }, { status, headers: NO_STORE });

/** The cover of an event. Before students may see the event, only its organisers get the picture. */
async function sendCover(request: Request, eventId: string): Promise<NextResponse> {
  const sessions = await readSessions(request);
  const found = await readWorkspace(() => {
    const event = getServerWorkspace().events.find((e) => e.id === eventId);
    if (!event?.bannerUrl) return null;
    if (isPublic(event)) return { picture: event.bannerUrl, isOpen: true };
    const { organizer } = resolveActor(sessions);
    return organizer && getWorkspaceOwnerId(organizer) === event.ownerId ? { picture: event.bannerUrl, isOpen: false } : null;
  });
  const [, type, data] = /^data:(image\/(?:png|jpeg|webp));base64,(.+)$/.exec(found?.picture || "") || [];
  if (!found || !data) return refuse(404, "This picture was not found.");
  return new NextResponse(Buffer.from(data, "base64"), {
    headers: {
      "Content-Type": type,
      "X-Content-Type-Options": "nosniff",
      // The address changes with the picture.
      "Cache-Control": found.isOpen ? "public, max-age=86400" : "private, max-age=300",
    },
  });
}

/** Sends the caller to the file through a link that works for two minutes. */
export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const coverOf = searchParams.get("cover");
    if (coverOf) return await sendCover(request, coverOf);
    const id = searchParams.get("id") || "";
    const key = searchParams.get("key");
    if (key) {
      if (getSupabaseAdminClient()) return refuse(404, "This file was not found.");
      const file = await readWorkspace(() => getServerWorkspace().storedFiles.find((f) => f.id === id));
      const bytes = file && (await readLocalFile(file, Number(searchParams.get("until")), key));
      if (!bytes) return refuse(404, "This link has stopped working. Open the file again.");
      return new NextResponse(Buffer.from(bytes), {
        headers: {
          ...NO_STORE,
          "Content-Type": file.type,
          "Content-Disposition": `attachment; filename="${file.id}"`,
          "X-Content-Type-Options": "nosniff",
        },
      });
    }

    const sessions = await readSessions(request);
    const file = await readWorkspace(() => {
      const state = getServerWorkspace();
      const found = state.storedFiles.find((f) => f.id === id);
      const team = state.teams.find((t) => t.id === found?.teamId);
      if (!found || !team) return null;
      const actor = resolveActor(sessions);
      if (participantOwnsTeam(team, actor.participant) || ticketProvesTeam(team, searchParams.get("ticket") || "")) return found;
      if (checkStaffAccess(actor, "readSubmissions", team.eventId)) return null;
      const isBlocked =
        isJudgeOnly(actor.organizer) &&
        !canJudgeAccessTeam({ user: actor.organizer, eventId: team.eventId, team, assignments: state.judgeAssignments }).allowed;
      return isBlocked ? null : found;
    });
    // The same answer for "does not exist" and "not yours".
    if (!file) return refuse(404, "This file was not found.");
    return NextResponse.redirect(new URL(await linkTo(file), request.url), { status: 302, headers: NO_STORE });
  } catch (error) {
    return errorResponse(error, "Invalid request.");
  }
}

export async function POST(request: Request) {
  if (!verifySameOrigin(request)) return refuse(403, "Invalid request origin.");
  try {
    if (Number(request.headers.get("content-length") || 0) > MAX_FILE_BYTES + 50_000) {
      return refuse(413, "This file is too large. The limit is 4 MB.");
    }
    const ip = getClientIp(request);
    const form = await request.formData().catch(() => null);
    const upload = form?.get("file");
    const teamId = String(form?.get("teamId") || "");
    const phaseId = String(form?.get("phaseId") || "");
    const ticketId = String(form?.get("ticketId") || "");
    if (!(upload instanceof File) || !teamId) return refuse(400, "Choose a file.");
    if (!(await readSettings()).uploads) return refuse(403, "File uploads are switched off for a short time.");
    const limit = await checkSharedRateLimit(`upload:${teamId.slice(0, 160)}`, 20, 60 * 60_000);
    if (!limit.allowed) return refuse(429, "Too many files in one hour. Please try again later.");
    if (upload.size > MAX_FILE_BYTES) return refuse(413, "This file is too large. The limit is 4 MB.");
    const bytes = new Uint8Array(await upload.arrayBuffer());
    const type = realFileType(bytes);
    if (!type) {
      auditSecurityEvent("upload_blocked", { ip, reason: "type" });
      return refuse(415, "Send a PDF, PNG or JPG file.");
    }

    const sessions = await readSessions(request);
    const check = () => {
      const state = getServerWorkspace();
      const team = state.teams.find((t) => t.id === teamId);
      const event = state.events.find((e) => e.id === team?.eventId);
      if (!team || !event || !(participantOwnsTeam(team, resolveActor(sessions).participant) || ticketProvesTeam(team, ticketId))) {
        return { status: 404, error: "This squad was not found." };
      }
      if (!isAdmitted(team)) return { status: 403, error: "Your squad has no place in this event yet." };
      const phase = event.phases?.find((p) => p.id === phaseId);
      const isLate = phase
        ? hasPassed(phase.deadline, event.timezoneOffsetMinutes)
        : isTeamLocked(event) && hasPassed(event.endDate, event.timezoneOffsetMinutes);
      if (isLate || event.stage === "results" || event.stage === "archived") {
        return { status: 403, error: "The deadline for this phase has passed." };
      }
      if (state.storedFiles.filter((f) => f.teamId === team.id).length >= MAX_FILES_PER_TEAM) {
        return { status: 409, error: `A squad can send at most ${MAX_FILES_PER_TEAM} files.` };
      }
      return { status: 200, event };
    };
    const allowed = await readWorkspace(check);
    if (!allowed.event) return refuse(allowed.status, allowed.error || "Not allowed.");
    const file: StoredFile = {
      id: newId("file"),
      eventId: allowed.event.id,
      teamId,
      name: stripControlChars(upload.name, 100).replace(/[\\/"<>:|?*]/g, "_") || "file",
      type,
      size: upload.size,
      uploadedAt: new Date().toISOString(),
    };
    await saveFile(file, bytes);
    const again = await runWorkspaceTransaction(() => {
      const result = check();
      if (result.event) {
        const state = getServerWorkspace();
        saveState({ ...state, storedFiles: [file, ...state.storedFiles] });
      }
      return result;
    });
    if (!again.event) return refuse(again.status, again.error || "Not allowed.");
    return NextResponse.json({ ok: true, file }, { headers: NO_STORE });
  } catch (error) {
    return errorResponse(error, "Invalid file.");
  }
}
