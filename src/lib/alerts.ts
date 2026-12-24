import { callAccounts } from "./accountsDb";
import { deliverNow } from "./mail";

export type AlertSeverity = "info" | "warning" | "serious";

/**
 * Tells the site's admins about a problem. The same `key` again only raises a count, and a
 * serious one is emailed at most once an hour. Never pass codes, tokens or payment details.
 */
export async function raiseAlert(
  key: string,
  severity: AlertSeverity,
  title: string,
  details: Record<string, string | number | boolean | undefined> = {}
): Promise<void> {
  try {
    const { email } = await callAccounts<{ email: boolean }>("app_alert_raise", {
      p_key: key,
      p_severity: severity,
      p_title: title,
      p_details: details,
    });
    if (!email) return;
    const staff = await callAccounts<Array<{ email: string; role: string }>>("app_staff_list", {});
    await deliverNow(
      staff
        .filter((s) => s.role === "platform_admin")
        .map((s) => ({ to: s.email, subject: `Alert: ${title}`, body: `${title}\n\nOpen the admin panel, then Security, to see more.` }))
    );
  } catch {
    // The alert is about another problem, which must still get its own answer.
  }
}

/** Which security events need someone's attention. The rest are only listed. */
const RULES: Array<{ type: RegExp; severity: AlertSeverity; title: string }> = [
  { type: /^staff_code_locked$/, severity: "serious", title: "Someone guessed admin codes until they were blocked" },
  { type: /^staff_new_device$/, severity: "warning", title: "An admin signed in on a new device" },
  { type: /^webhook_(invalid_signature|failed)$/, severity: "warning", title: "Payment messages are being refused" },
  { type: /^code_too_many$/, severity: "warning", title: "Email codes are being guessed" },
  { type: /^large_export$/, severity: "warning", title: "A large export was made" },
  { type: /^unusual_refund$/, severity: "serious", title: "An unusual refund was recorded" },
  { type: /^payment_mismatch$/, severity: "serious", title: "Our payments and the provider's do not match" },
  { type: /^backup_failed$/, severity: "serious", title: "The daily backup failed" },
  { type: /^server_error$/, severity: "warning", title: "The server had an error" },
];

export async function alertFor(type: string, details: Record<string, string | number | boolean | undefined>): Promise<void> {
  const rule = RULES.find((r) => r.type.test(type));
  if (rule) await raiseAlert(type, rule.severity, rule.title, details);
}
