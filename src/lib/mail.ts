import type { EmailDelivery } from "@/types";
import { sendEmails } from "./resend";
import { escapeHtml } from "./security";
import { SITE_NAME } from "./seo";
import { getServerWorkspace, runWorkspaceTransaction, saveState } from "./serverStore";
import { readSettings } from "./siteSettings";

type Mail = Pick<EmailDelivery, "to" | "subject" | "body">;

const MAX_TRIES = 3;
/** Resend takes 100 at once. This many fit in one request to our server. */
const BATCH = 200;

/** Plain text in, safe HTML out. Nothing a person typed can become markup. */
export const mailHtml = (body: string): string =>
  `<div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#132126;font-size:15px;line-height:1.6">${escapeHtml(
    body
  ).replace(/\n/g, "<br>")}<p style="margin-top:24px;font-size:12px;color:#5b6b71">Sent through ${escapeHtml(SITE_NAME)}.</p></div>`;

/** Null when nothing may be sent: no service, or an admin has not switched emails on. */
async function sender(): Promise<{ key: string; from: string } | null> {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM_ADDRESS;
  if (!key || !from || !(await readSettings()).emails) return null;
  return { key, from };
}

export const canSendNow = async (): Promise<boolean> => Boolean(await sender());

/** Sends without a record. Only for alerts to the site's own admins, and test sends. */
export async function deliverNow(mails: Mail[]): Promise<boolean[]> {
  const via = await sender();
  if (!via || mails.length === 0) return mails.map(() => false);
  return sendEmails(via.key, via.from, mails.map((m) => ({ to: m.to, subject: m.subject, html: mailHtml(m.body) })));
}

/**
 * Sends what is in line. Each email is claimed first, so two servers never send the same one.
 */
export async function flushMail(): Promise<{ sent: number; failed: number; held: number }> {
  const via = await sender();
  const claim = Date.now();
  const mails = await runWorkspaceTransaction(() => {
    const state = getServerWorkspace();
    const waiting = state.deliveries.filter((d) => d.status === "waiting" && !(d.claimedAt && claim - d.claimedAt < 120_000)).slice(0, BATCH);
    if (waiting.length === 0) return [];
    const ids = new Set(waiting.map((d) => d.id));
    saveState({
      ...state,
      deliveries: state.deliveries.map((d) =>
        ids.has(d.id) ? { ...d, ...(via ? { claimedAt: claim } : { status: "held" as const }) } : d
      ),
    });
    return waiting;
  });
  if (!via) return { sent: 0, failed: 0, held: mails.length };
  const mine = await runWorkspaceTransaction(() => {
    const current = new Map(getServerWorkspace().deliveries.map((d) => [d.id, d]));
    return mails.filter((m) => current.get(m.id)?.claimedAt === claim);
  });
  const results = await sendEmails(via.key, via.from, mine.map((m) => ({ to: m.to, subject: m.subject, html: mailHtml(m.body) })));
  const outcome = new Map(mine.map((m, i) => [m.id, results[i]]));
  if (mine.length > 0) {
    await runWorkspaceTransaction(() => {
      const state = getServerWorkspace();
      saveState({
        ...state,
        deliveries: state.deliveries.map((d) => {
          const ok = outcome.get(d.id);
          if (ok === undefined) return d;
          const tries = d.tries + 1;
          return ok
            ? { ...d, status: "sent" as const, tries, sentAt: new Date().toISOString() }
            : { ...d, status: tries >= MAX_TRIES ? ("failed" as const) : ("waiting" as const), tries, claimedAt: undefined };
        }),
      });
    });
  }
  const sent = results.filter(Boolean).length;
  return { sent, failed: results.length - sent, held: 0 };
}
