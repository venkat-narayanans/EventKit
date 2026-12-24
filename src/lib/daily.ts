import { callAccounts } from "./accountsDb";
import { raiseAlert } from "./alerts";
import { GatewayKeysError } from "./gateways/types";
import { flushMail } from "./mail";
import { releaseDueMessages } from "./messages";
import { findMismatches } from "./paymentRecords";
import { auditSecurityEvent } from "./serverSecurity";
import { getServerWorkspace, readWorkspace, runWorkspaceTransaction } from "./serverStore";
import { checkSharedRateLimit } from "./sharedRateLimit";
import { settleOpenOrders } from "./teamPayments";

export interface DailyReport {
  records: number;
  backupOk: boolean;
  /** Payments that the provider had and we did not know about. */
  found: number;
  mismatches: number;
  messages: number;
}

/** Once a day: a tested copy of the records, the payment comparison, planned messages and tidying up. */
export async function runDailyJobs(reason: string): Promise<DailyReport> {
  const made = await callAccounts<{ id: number; rows: number }>("app_backup_take", { p_reason: reason });
  const checked = await callAccounts<{ ok: boolean }>("app_backup_check", { p_backup: made.id });
  if (!checked.ok) await raiseAlert("backup_failed", "serious", "The daily backup is damaged", { backup: made.id });

  // Asks the provider about every order that we still think is open.
  const owners = await readWorkspace(() =>
    Array.from(new Set(getServerWorkspace().feeOrders.filter((o) => o.status === "created").map((o) => o.ownerId)))
  );
  let found = 0;
  for (const owner of owners) {
    try {
      found += await settleOpenOrders(owner, 100);
    } catch (error) {
      auditSecurityEvent("payment_comparison_failed", {});
      // Keys that one college withdrew say nothing about the others.
      if (!(error instanceof GatewayKeysError)) break;
    }
  }
  const mismatches = await readWorkspace(findMismatches);
  if (mismatches.length > 0) {
    await raiseAlert("payment_mismatch", "serious", "Payment records do not fit together", { count: mismatches.length });
  }

  const messages = await runWorkspaceTransaction(() => releaseDueMessages());
  await flushMail();
  await callAccounts("app_cleanup", {});
  return { records: made.rows, backupOk: checked.ok, found, mismatches: mismatches.length, messages };
}

/** True for one caller in 20 hours, across all servers. */
const takeTurn = async () => (await checkSharedRateLimit("daily-jobs", 1, 20 * 60 * 60_000)).allowed;

/**
 * Runs the daily jobs when nobody has today. The hourly check of the site calls this, so the
 * backup does not depend on the host's timer or its CRON_SECRET.
 */
export async function runDailyJobsIfDue(): Promise<void> {
  if (!(await takeTurn())) return;
  try {
    await runDailyJobs("daily");
  } catch (error) {
    await raiseAlert("daily_failed", "serious", "The daily jobs stopped with an error");
    throw error;
  }
}

/** The host's own timer. It always runs, and the hourly check then has nothing left to do. */
export async function runDailyJobsNow(): Promise<DailyReport> {
  await takeTurn();
  return runDailyJobs("daily");
}
