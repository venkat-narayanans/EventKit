export interface OutgoingEmail {
  to: string;
  subject: string;
  html: string;
}

const BATCH_SIZE = 100;

/**
 * Sends emails through Resend, 100 per request, one request at a time, because
 * Resend refuses many requests at once. Returns one result per email, in order.
 */
export async function sendEmails(
  apiKey: string,
  from: string,
  emails: OutgoingEmail[]
): Promise<boolean[]> {
  const results: boolean[] = [];
  for (let i = 0; i < emails.length; i += BATCH_SIZE) {
    const batch = emails.slice(i, i + BATCH_SIZE);
    if (i > 0) await new Promise((r) => setTimeout(r, 600));
    let ok = false;
    try {
      const res = await fetch("https://api.resend.com/emails/batch", {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify(batch.map((e) => ({ from, to: [e.to], subject: e.subject, html: e.html }))),
        signal: AbortSignal.timeout(15_000),
      });
      ok = res.ok;
      if (!ok) console.error("[EMAIL] Resend refused a batch with status", res.status);
    } catch (error) {
      console.error("[EMAIL]", (error as Error)?.message);
    }
    for (const _ of batch) results.push(ok);
  }
  return results;
}
