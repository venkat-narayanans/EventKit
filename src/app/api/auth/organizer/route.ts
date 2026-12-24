import { NextResponse } from "next/server";
import {
  errorResponse,
  NO_STORE,
  readSessions,
  resolveActor,
  signIn,
  SUSPENDED,
} from "@/lib/apiSession";
import { checkRateLimit, getClientIp, verifySameOrigin } from "@/lib/security";
import { auditSecurityEvent, maskEmail } from "@/lib/serverSecurity";
import type { Session } from "@/lib/sessions";
import {
  completeServerOrganizerSetup,
  createServerVolunteer,
  deleteServerVolunteer,
  listServerVolunteers,
  loginServerOrganizer,
  registerServerOrganizer,
  runWorkspaceTransaction,
  updateServerVolunteer,
} from "@/lib/serverStore";
import { checkLoginLimit, checkSharedRateLimit } from "@/lib/sharedRateLimit";
import type { OrganizerAccount, VolunteerPermission, VolunteerRoleId } from "@/types";

export const dynamic = "force-dynamic";

interface OrganizerBody {
  action?: string;
  volunteerId?: string;
  email?: string;
  password?: string;
  name?: string;
  institution?: string;
  volunteerRole?: VolunteerRoleId;
  assignedPermissions?: VolunteerPermission[];
  assignedEventIds?: string[];
  active?: boolean;
}

function refuse(status: number, error: string, headers?: Record<string, string>) {
  return NextResponse.json({ ok: false, error }, { status, headers });
}

async function signedIn(
  request: Request,
  previous: Session | null,
  organizer: Omit<OrganizerAccount, "password">,
  body: Record<string, unknown>
) {
  const response = NextResponse.json(body, { headers: NO_STORE });
  return (await signIn(request, response, organizer, "organizer", { previous }))
    ? response
    : refuse(403, SUSPENDED);
}

export async function POST(request: Request) {
  const ip = getClientIp(request);
  if (!verifySameOrigin(request)) {
    auditSecurityEvent("organizer_auth_csrf_blocked", { ip });
    return refuse(403, "Invalid request origin.");
  }
  const rate = checkRateLimit(`organizer-auth:${ip}`, 60, 60_000);
  if (!rate.allowed) {
    auditSecurityEvent("organizer_auth_rate_limited", { ip });
    return refuse(429, "Too many authentication attempts. Please wait a minute.", {
      "Retry-After": String(rate.retryAfterSeconds),
    });
  }

  try {
    const body = (await request.json()) as OrganizerBody;
    const sessions = await readSessions(request);

    switch (body.action) {
      case "register": {
        const limit = await checkSharedRateLimit(`org-register:${ip}`, 20, 60 * 60_000);
        if (!limit.allowed) {
          auditSecurityEvent("organizer_register_rate_limited", { ip });
          return refuse(429, "Too many new accounts from your network. Please try again later.", {
            "Retry-After": String(limit.retryAfterSeconds),
          });
        }
        // The id and plan are decided here. Values sent by the browser are ignored.
        const res = await runWorkspaceTransaction(() =>
          registerServerOrganizer({
            email: String(body.email || ""),
            password: String(body.password || ""),
            name: String(body.name || ""),
            institution: String(body.institution || ""),
          })
        );
        if (!res.ok) return refuse(400, res.error);
        auditSecurityEvent("organizer_registered", { email: maskEmail(res.organizer.email) });
        return signedIn(request, sessions.organizer, res.organizer, res);
      }

      case "login": {
        const email = String(body.email || "").trim().toLowerCase();
        const limit = await checkLoginLimit("org", ip, email);
        if (!limit.allowed) {
          auditSecurityEvent("organizer_login_locked", { ip, email: maskEmail(email) });
          return refuse(
            429,
            "Too many failed login attempts. Please wait a minute before trying again.",
            { "Retry-After": String(limit.retryAfterSeconds) }
          );
        }
        const res = await runWorkspaceTransaction(() =>
          loginServerOrganizer(email, String(body.password || ""))
        );
        if (!res.ok) {
          auditSecurityEvent("organizer_login_failed", { ip, email: maskEmail(email) });
          return refuse(401, res.error);
        }
        auditSecurityEvent("organizer_login_success", { email: maskEmail(res.organizer.email) });
        return signedIn(request, sessions.organizer, res.organizer, res);
      }

      case "completeSetup": {
        const res = await runWorkspaceTransaction(() => {
          const { organizer } = resolveActor(sessions);
          if (!organizer) return null;
          if (organizer.passwordConfigured || organizer.accountRole === "volunteer") {
            return { ok: false as const, error: "This account is already set up." };
          }
          return completeServerOrganizerSetup({
            organizerId: organizer.id,
            email: organizer.email,
            name: String(body.name || ""),
            institution: String(body.institution || ""),
            password: String(body.password || ""),
          });
        });
        if (!res) return refuse(401, "Authentication session expired. Please sign in again.");
        if (!res.ok) return refuse(400, res.error);
        auditSecurityEvent("organizer_setup_completed", {
          email: maskEmail(res.organizer.email),
        });
        return signedIn(request, sessions.organizer, res.organizer, res);
      }

      case "listVolunteers":
      case "createVolunteer":
      case "updateVolunteer":
      case "deleteVolunteer": {
        const { action } = body;
        const result = await runWorkspaceTransaction(() => {
          const { organizer } = resolveActor(sessions);
          if (!organizer) return { status: 401, error: "Unauthorized." };
          if (organizer.accountRole === "volunteer") {
            return {
              status: 403,
              error: "Only the organizer owner can manage volunteer accounts.",
            };
          }
          const ownerId = organizer.id;
          const details = {
            ownerId,
            volunteerRole: body.volunteerRole,
            assignedPermissions: body.assignedPermissions,
            assignedEventIds: body.assignedEventIds,
          };
          const res =
            action === "createVolunteer"
              ? createServerVolunteer({
                  ...details,
                  email: String(body.email || ""),
                  password: String(body.password || ""),
                  name: String(body.name || ""),
                  volunteerRole: body.volunteerRole || "registration_desk",
                })
              : action === "updateVolunteer"
              ? updateServerVolunteer({
                  ...details,
                  volunteerId: String(body.volunteerId || ""),
                  name: body.name,
                  password: body.password,
                  active: body.active,
                })
              : action === "deleteVolunteer"
              ? deleteServerVolunteer({ ownerId, volunteerId: String(body.volunteerId || "") })
              : { ok: true as const };
          if (!res.ok) return { status: 400, error: res.error || "Could not save." };
          return {
            status: 200,
            ownerId,
            volunteer: "volunteer" in res ? res.volunteer : undefined,
            volunteers: listServerVolunteers(ownerId),
          };
        });
        if (result.error !== undefined) return refuse(result.status, result.error);
        if (action !== "listVolunteers") {
          auditSecurityEvent("volunteer_changed", {
            action,
            ownerId: result.ownerId || "",
            volunteerId: result.volunteer?.id || body.volunteerId || "",
          });
        }
        return NextResponse.json(
          { ok: true, volunteer: result.volunteer, volunteers: result.volunteers },
          { headers: NO_STORE }
        );
      }

      case "updatePlan":
      case "verifySubscription":
        auditSecurityEvent("organizer_plan_spoof_blocked", { ip });
        return refuse(
          403,
          "Plans change only through /api/payments/verify with signed proof of payment."
        );

      default:
        return refuse(400, "Unsupported organizer action.");
    }
  } catch (error) {
    return errorResponse(error, "Malformed organizer auth payload.");
  }
}
