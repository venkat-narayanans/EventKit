import { after } from "next/server";
import { flushMail } from "./mail";
import { releaseDueMessages } from "./messages";
import { getServerWorkspace, runWorkspaceTransaction } from "./serverStore";

/** Work that continues after the answer was sent, so nobody waits for it. */
export function runAfterResponse(work: () => Promise<unknown>): void {
  const safely = () => work().then(() => undefined, (e) => console.error("[background]", e instanceof Error ? e.message : "failed"));
  try {
    after(safely);
  } catch {
    // Outside a request, for example in a test.
    void safely();
  }
}

const isDue = (now: string) => getServerWorkspace().messages.some((m) => m.status === "scheduled" && m.sendAt <= now);

/**
 * Sends the messages whose time has come and the emails in line. Any visit to the site starts
 * it, because the free hosting plan runs its own timer only once a day.
 */
export function sendDueMail(): void {
  if (!isDue(new Date().toISOString()) && !getServerWorkspace().deliveries.some((d) => d.status === "waiting")) return;
  runAfterResponse(async () => {
    await runWorkspaceTransaction(() => releaseDueMessages());
    await flushMail();
  });
}
