import { NextResponse } from "next/server";
import {
  completeServerOrganizerSetup,
  createServerVolunteer,
  deleteServerVolunteer,
  ensureServerWorkspaceHydrated,
  flushServerWorkspaceToRemote,
  getServerOrganizerByIdentity,
  listServerVolunteers,
  loginServerOrganizer,
  registerServerOrganizer,
  updateServerOrganizerPlan,
  updateServerVolunteer,
} from "@/lib/serverStore";
import type { VolunteerPermission, VolunteerRoleId } from "@/types";
import { checkRateLimit, getClientIp, verifySameOrigin } from "@/lib/security";
import {
  auditSecurityEvent,
  getSessionCookieOptions,
  maskEmail,
  readVerifiedCookieSession,
  SESSION_COOKIE_NAME,
  signSessionToken,
} from "@/lib/serverSecurity";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

async function resolveAuthenticatedIdentity(): Promise<{
  userId?: string;
  email?: string;
} | null> {
  const cookieSession = readVerifiedCookieSession();
  if (cookieSession?.role === "organizer") {
    return { userId: cookieSession.userId, email: cookieSession.email };
  }
  try {
    const supabase = createSupabaseServerClient();
    if (supabase) {
      const { data, error } = await supabase.auth.getUser();
      if (!error && data.user?.email) {
        return { email: data.user.email.toLowerCase() };
      }
    }
  } catch {
    // Non-cookie test context
  }
  return null;
}

export async function POST(request: Request) {
  if (!verifySameOrigin(request)) {
    auditSecurityEvent("organizer_auth_csrf_blocked", { ip: getClientIp(request) });
    return NextResponse.json(
      { ok: false, error: "Invalid request origin." },
      { status: 403 }
    );
  }

  const ip = getClientIp(request);
  const rate = checkRateLimit(`organizer-auth:${ip}`, 30, 60_000);
  if (!rate.allowed) {
    auditSecurityEvent("organizer_auth_rate_limited", { ip });
    return NextResponse.json(
      { ok: false, error: "Too many authentication attempts. Please wait a minute." },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
    );
  }

  try {
    await ensureServerWorkspaceHydrated();
    const body = (await request.json()) as {
      action?: string;
      id?: string;
      organizerId?: string;
      volunteerId?: string;
      email?: string;
      password?: string;
      name?: string;
      institution?: string;
      plan?: "single" | "pro" | "enterprise";
      volunteerRole?: VolunteerRoleId;
      assignedPermissions?: VolunteerPermission[];
      assignedEventIds?: string[];
      active?: boolean;
    };

    if (body.action === "register") {
      const res = registerServerOrganizer({
        id: body.id,
        email: body.email || "",
        password: body.password || "",
        name: body.name || "",
        institution: body.institution || "",
        plan: body.plan || "pro",
      });
      if (!res.ok) {
        return NextResponse.json({ ok: false, error: res.error }, { status: 400 });
      }
      await flushServerWorkspaceToRemote();
      auditSecurityEvent("organizer_registered", { email: maskEmail(res.organizer.email) });

      const response = NextResponse.json(res);
      response.cookies.set(
        SESSION_COOKIE_NAME,
        signSessionToken({
          userId: res.organizer.id,
          email: res.organizer.email,
          role: "organizer",
        }),
        getSessionCookieOptions()
      );
      response.cookies.set("festra_auth_role", "organizer", getSessionCookieOptions());
      return response;
    }

    if (body.action === "login") {
      const emailKey = (body.email || "").trim().toLowerCase();
      const loginLimit = checkRateLimit(`login-org:${ip}:${emailKey}`, 8, 60_000);
      if (!loginLimit.allowed) {
        auditSecurityEvent("organizer_login_locked", { ip, email: maskEmail(emailKey) });
        return NextResponse.json(
          {
            ok: false,
            error: "Too many failed login attempts. Please wait a minute before trying again.",
          },
          { status: 429, headers: { "Retry-After": String(loginLimit.retryAfterSeconds) } }
        );
      }

      const res = loginServerOrganizer(body.email || "", body.password || "");
      if (!res.ok) {
        auditSecurityEvent("organizer_login_failed", { ip, email: maskEmail(emailKey) });
        return NextResponse.json({ ok: false, error: res.error }, { status: 401 });
      }
      await flushServerWorkspaceToRemote();
      auditSecurityEvent("organizer_login_success", { email: maskEmail(res.organizer.email) });

      const response = NextResponse.json(res);
      response.cookies.set(
        SESSION_COOKIE_NAME,
        signSessionToken({
          userId: res.organizer.id,
          email: res.organizer.email,
          role: "organizer",
        }),
        getSessionCookieOptions()
      );
      response.cookies.set("festra_auth_role", "organizer", getSessionCookieOptions());
      return response;
    }

    if (body.action === "completeSetup") {
      const identity = await resolveAuthenticatedIdentity();
      if (!identity?.email) {
        return NextResponse.json(
          { ok: false, error: "Authentication session expired. Please sign in again." },
          { status: 401 }
        );
      }

      const res = completeServerOrganizerSetup({
        organizerId: identity.userId,
        email: identity.email,
        name: body.name || "",
        institution: body.institution || "",
        password: body.password || "",
        plan: body.plan,
      });
      if (!res.ok) {
        return NextResponse.json({ ok: false, error: res.error }, { status: 400 });
      }
      await flushServerWorkspaceToRemote();
      auditSecurityEvent("organizer_setup_completed", { email: maskEmail(res.organizer.email) });

      const response = NextResponse.json(res);
      response.cookies.set(
        SESSION_COOKIE_NAME,
        signSessionToken({
          userId: res.organizer.id,
          email: res.organizer.email,
          role: "organizer",
        }),
        getSessionCookieOptions()
      );
      response.cookies.set("festra_auth_role", "organizer", getSessionCookieOptions());
      return response;
    }

    if (body.action === "updatePlan") {
      const identity = await resolveAuthenticatedIdentity();
      if (!identity) {
        return NextResponse.json(
          { ok: false, error: "Unauthorized plan change." },
          { status: 401 }
        );
      }
      if (!body.plan) {
        return NextResponse.json({ ok: false, error: "Missing plan." }, { status: 400 });
      }
      const updated = updateServerOrganizerPlan({
        organizerId: identity.userId,
        email: identity.email,
        plan: body.plan,
      });
      await flushServerWorkspaceToRemote();
      return NextResponse.json({ ok: Boolean(updated), organizer: updated });
    }

    if (body.action === "listVolunteers") {
      const identity = await resolveAuthenticatedIdentity();
      if (!identity) {
        return NextResponse.json({ ok: false, error: "Unauthorized." }, { status: 401 });
      }
      const actor = getServerOrganizerByIdentity({
        organizerId: identity.userId,
        email: identity.email,
      });
      if (!actor || actor.accountRole === "volunteer") {
        return NextResponse.json(
          { ok: false, error: "Only the organizer owner can manage volunteer accounts." },
          { status: 403 }
        );
      }
      return NextResponse.json({
        ok: true,
        volunteers: listServerVolunteers(actor.id),
      });
    }

    if (body.action === "createVolunteer") {
      const identity = await resolveAuthenticatedIdentity();
      if (!identity) {
        return NextResponse.json({ ok: false, error: "Unauthorized." }, { status: 401 });
      }
      const actor = getServerOrganizerByIdentity({
        organizerId: identity.userId,
        email: identity.email,
      });
      if (!actor || actor.accountRole === "volunteer") {
        return NextResponse.json(
          { ok: false, error: "Only the organizer owner can create volunteer accounts." },
          { status: 403 }
        );
      }
      const res = createServerVolunteer({
        id: body.id,
        ownerId: actor.id,
        email: body.email || "",
        password: body.password || "",
        name: body.name || "",
        volunteerRole: body.volunteerRole || "registration_desk",
        assignedPermissions: body.assignedPermissions,
        assignedEventIds: body.assignedEventIds,
      });
      if (!res.ok) {
        return NextResponse.json({ ok: false, error: res.error }, { status: 400 });
      }
      await flushServerWorkspaceToRemote();
      auditSecurityEvent("volunteer_created", {
        ownerId: actor.id,
        email: maskEmail(res.volunteer.email),
      });
      return NextResponse.json({
        ok: true,
        volunteer: res.volunteer,
        volunteers: listServerVolunteers(actor.id),
      });
    }

    if (body.action === "updateVolunteer") {
      const identity = await resolveAuthenticatedIdentity();
      if (!identity) {
        return NextResponse.json({ ok: false, error: "Unauthorized." }, { status: 401 });
      }
      const actor = getServerOrganizerByIdentity({
        organizerId: identity.userId,
        email: identity.email,
      });
      if (!actor || actor.accountRole === "volunteer") {
        return NextResponse.json(
          { ok: false, error: "Only the organizer owner can update volunteer accounts." },
          { status: 403 }
        );
      }
      const res = updateServerVolunteer({
        ownerId: actor.id,
        volunteerId: body.volunteerId || "",
        name: body.name,
        password: body.password,
        volunteerRole: body.volunteerRole,
        assignedPermissions: body.assignedPermissions,
        assignedEventIds: body.assignedEventIds,
        active: body.active,
      });
      if (!res.ok) {
        return NextResponse.json({ ok: false, error: res.error }, { status: 400 });
      }
      await flushServerWorkspaceToRemote();
      auditSecurityEvent("volunteer_updated", {
        ownerId: actor.id,
        volunteerId: res.volunteer.id,
      });
      return NextResponse.json({
        ok: true,
        volunteer: res.volunteer,
        volunteers: listServerVolunteers(actor.id),
      });
    }

    if (body.action === "deleteVolunteer") {
      const identity = await resolveAuthenticatedIdentity();
      if (!identity) {
        return NextResponse.json({ ok: false, error: "Unauthorized." }, { status: 401 });
      }
      const actor = getServerOrganizerByIdentity({
        organizerId: identity.userId,
        email: identity.email,
      });
      if (!actor || actor.accountRole === "volunteer") {
        return NextResponse.json(
          { ok: false, error: "Only the organizer owner can remove volunteer accounts." },
          { status: 403 }
        );
      }
      const res = deleteServerVolunteer({
        ownerId: actor.id,
        volunteerId: body.volunteerId || "",
      });
      if (!res.ok) {
        return NextResponse.json({ ok: false, error: res.error }, { status: 400 });
      }
      await flushServerWorkspaceToRemote();
      auditSecurityEvent("volunteer_deleted", {
        ownerId: actor.id,
        volunteerId: body.volunteerId || "",
      });
      return NextResponse.json({
        ok: true,
        volunteers: listServerVolunteers(actor.id),
      });
    }

    if (body.action === "verifySubscription") {
      auditSecurityEvent("organizer_verify_spoof_blocked", { ip });
      return NextResponse.json(
        {
          ok: false,
          error: "Subscription verification must complete via /api/payments/verify with signed proof.",
        },
        { status: 403 }
      );
    }

    return NextResponse.json(
      { ok: false, error: "Unsupported organizer action." },
      { status: 400 }
    );
  } catch {
    return NextResponse.json(
      { ok: false, error: "Malformed organizer auth payload." },
      { status: 400 }
    );
  }
}
