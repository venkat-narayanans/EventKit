import crypto from "crypto";
import { accountsSpace, callAccounts } from "./accountsDb";
import { sendEmails } from "./resend";
import { keyedHash } from "./serverKeys";

/**
 * Sign-in codes by email. The database keeps only a keyed hash, and it decides whether a
 * code is new enough, unused and not guessed at too often.
 */

/** Off until the site has its own email address to send from. */
export const canEmailCodes = () => Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM_ADDRESS);

const hashCode = (email: string, code: string) => keyedHash("codes", `${accountsSpace()}|${email}|${code}`);

export type SendResult = { ok: true } | { ok: false; reason: "wait" | "limit" | "failed"; retryAfterSeconds: number };

export async function sendCode(email: string, ip: string): Promise<SendResult> {
  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
  const made = await callAccounts<SendResult>("app_code_create", {
    p_email: email,
    p_code_hash: hashCode(email, code),
    p_ip_hash: keyedHash("limits", ip),
  });
  if (!made.ok) return made;
  const [sent] = await sendEmails(process.env.RESEND_API_KEY!, process.env.EMAIL_FROM_ADDRESS!, [
    {
      to: email,
      subject: "Your sign-in code",
      html: `<p>Your sign-in code is:</p>
<p style="font-size:28px;font-weight:600;letter-spacing:6px">${code}</p>
<p>It works once, for 10 minutes. Nobody from our team will ever ask you for it.</p>
<p>If you did not ask for a code, you can ignore this email.</p>`,
    },
  ]);
  return sent ? { ok: true } : { ok: false, reason: "failed", retryAfterSeconds: 60 };
}

export type CheckResult = { ok: true } | { ok: false; reason: "expired" | "too_many" | "wrong" };

export const checkCode = (email: string, code: string) =>
  callAccounts<CheckResult>("app_code_try", { p_email: email, p_code_hash: hashCode(email, code) });
