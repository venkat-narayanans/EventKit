import { NextResponse } from "next/server";
import { callAccounts } from "@/lib/accountsDb";
import { errorResponse, NO_STORE } from "@/lib/apiSession";
import { SITE_NAME } from "@/lib/seo";
import { auditSecurityEvent, maskEmail } from "@/lib/serverSecurity";
import { endSessions, isFresh, STAFF_COOKIE_NAME } from "@/lib/sessions";
import {
  beginAuthenticator,
  findStaff,
  passAuthenticator,
  passRecoveryCode,
  readSecondStep,
  staffRoute,
  withStaffCookie,
  writeAudit,
  whereFrom,
  type StaffSession,
  type StepResult,
} from "@/lib/staff";

export const dynamic = "force-dynamic";

/** How far this browser has got: Google, a first authenticator, a code, or in. */
export async function GET(request: Request) {
  try {
    const staff = await findStaff(request);
    if (!staff) return NextResponse.json({ ok: true, step: "google" }, { headers: NO_STORE });
    const { confirmed, recoveryCodesLeft } = await readSecondStep(staff);
    const step = !confirmed ? "enrol" : staff.secondStepAt ? "open" : "code";
    return NextResponse.json(
      {
        ok: true,
        step,
        email: staff.email,
        ...(step === "open" ? { role: staff.role, isFresh: isFresh(staff), recoveryCodesLeft } : {}),
      },
      { headers: NO_STORE }
    );
  } catch (error) {
    return errorResponse(error, "Invalid request.");
  }
}

const refuse = (status: number, code: string, error: string) =>
  NextResponse.json({ ok: false, code, error }, { status, headers: NO_STORE });

const WHY_NOT: Record<Exclude<StepResult, { ok: true }>["reason"], [number, string]> = {
  wrong: [401, "That code is not right, or it was already used. Wait for the next one."],
  too_many: [429, "Too many tries. Wait 15 minutes and try again."],
  confirm: [403, "Enter a code from your current authenticator app first."],
  signed_out: [401, "Please sign in to the admin panel again."],
};

/** Tells the admins when someone gets in with a kind of device they have not used before. */
async function noticeNewDevice(request: Request, staff: StaffSession) {
  const { p_device, p_ip } = whereFrom(request);
  const { rows } = await callAccounts<{ rows: Array<{ device: string }> }>("app_audit_page", {
    p_search: "", p_action: "staff", p_record_type: "user", p_record_id: staff.personId,
    p_from: null, p_to: null, p_down: true, p_offset: 0, p_limit: 500,
  });
  if (rows.length > 1 && rows.filter((r) => r.device === p_device).length === 1) {
    auditSecurityEvent("staff_new_device", { email: maskEmail(staff.email), ip: p_ip, device: p_device });
  }
}

export const POST = staffRoute(async (request, staff) => {
  const body = (await request.json()) as Record<string, unknown> | null;
  const code = String(body?.code || "").slice(0, 40);

  if (body?.action === "enrol") {
    const made = await beginAuthenticator(staff, `${SITE_NAME} admin`);
    return made
      ? NextResponse.json({ ok: true, ...made }, { headers: NO_STORE })
      : refuse(403, "confirm", WHY_NOT.confirm[1]);
  }

  const result =
    body?.action === "confirmEnrolment"
      ? await passAuthenticator(request, staff, code, true)
      : body?.action === "code"
      ? await passAuthenticator(request, staff, code, false)
      : body?.action === "recovery"
      ? await passRecoveryCode(request, staff, code)
      : null;
  if (!result) return refuse(400, "action", "Unsupported action.");
  if (!result.ok) return refuse(WHY_NOT[result.reason][0], result.reason, WHY_NOT[result.reason][1]);

  const action =
    body?.action === "confirmEnrolment"
      ? "staff.authenticator_set"
      : body?.action === "recovery"
      ? "staff.recovery_code_used"
      : staff.secondStepAt
      ? null
      : "staff.sign_in";
  if (action) {
    await writeAudit(request, staff, { action, recordType: "user", recordId: staff.personId });
    await noticeNewDevice(request, staff);
  }
  return withStaffCookie(
    NextResponse.json({ ok: true, recoveryCodes: result.recoveryCodes }, { headers: NO_STORE }),
    result.token
  );
});

export const DELETE = staffRoute(async (_request, staff) => {
  await endSessions({ personId: staff.personId, sessionId: staff.id, reason: "signed_out" });
  const response = NextResponse.json({ ok: true }, { headers: NO_STORE });
  response.cookies.delete(STAFF_COOKIE_NAME);
  return response;
});
