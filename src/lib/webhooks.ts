import { createHash } from "node:crypto";
import { callAccounts } from "./accountsDb";

/**
 * Runs `work` once for each webhook. A repeated one changes nothing. One that failed may run
 * again, because the provider sends it again.
 */
export async function oncePerWebhook(
  provider: string,
  event: { id?: string | null; type: string; rawBody: string },
  work: () => Promise<void>
): Promise<{ isNew: boolean }> {
  const id = event.id || createHash("sha256").update(event.rawBody).digest("hex");
  const args = { p_provider: provider, p_event_id: id.slice(0, 200) };
  const { isNew } = await callAccounts<{ isNew: boolean }>("app_webhook_take", { ...args, p_type: event.type.slice(0, 80) });
  if (!isNew) return { isNew };
  try {
    await work();
  } catch (error) {
    await callAccounts("app_webhook_done", { ...args, p_error: (error as Error)?.name || "failed" }).catch(() => undefined);
    throw error;
  }
  await callAccounts("app_webhook_done", { ...args, p_error: "" });
  return { isNew };
}
