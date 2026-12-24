import { callAccounts } from "../accountsDb";
import { admissionOf, stageOf } from "../eventStage";
import { findMismatches, listPayments } from "../paymentRecords";
import { getServerWorkspace, isOwnerApproved, readWorkspace } from "../serverStore";
import { mayStaff, type StaffSession } from "../staff";
import { judgingProgress } from "./tables";
import { dayOf, startOf, type Figure } from "./table";

export interface Attention {
  text: string;
  href: string;
  tone: "warn" | "bad";
}
export interface Overview {
  figures: Figure[];
  attention: Attention[];
  /** New registrations for each of the last 14 days. */
  days: Array<{ day: string; count: number }>;
}

const many = (n: number, one: string, more: string) => `${n} ${n === 1 ? one : more}`;

/** Each figure opens a table that holds exactly the records it counts. */
export async function loadOverview(staff: StaffSession): Promise<Overview> {
  const seesMoney = mayStaff(staff, "payments.read");
  const seesSecurity = mayStaff(staff, "security.read");
  const openAlerts = seesSecurity
    ? (await callAccounts<{ open: number }>("app_alerts_page", { p_status: "open", p_offset: 0, p_limit: 1 })).open
    : 0;
  return readWorkspace(() => {
    const state = getServerWorkspace();
    const payments = seesMoney ? listPayments() : [];
    const paidSince = (from: string) => payments.filter((p) => p.at >= from).reduce((n, p) => n + p.paidPaise, 0);
    const isActive = (s: string) => ["published", "registration_open", "running", "judging"].includes(s);
    const failedMails = state.deliveries.filter((d) => d.status === "failed").length;
    const failedPayments = payments.filter((p) => p.state === "failed").length;
    const figures: Figure[] = [
      { label: "Registrations", value: state.teams.length, href: "/admin/registrations" },
      { label: "Registered today", value: state.teams.filter((t) => t.registeredAt >= startOf("today")!).length, href: "/admin/registrations?f.when=today" },
      { label: "Active events", value: state.events.filter((e) => isActive(stageOf(e)) && isOwnerApproved(e.ownerId)).length, href: "/admin/events?f.is=active" },
      { label: "Submissions", value: state.submissions.filter((s) => !s.isDraft).length, href: "/admin/submissions?f.state=sent" },
      ...(seesMoney
        ? [
            { label: "Collected today", value: paidSince(startOf("today")!), kind: "money" as const, href: "/admin/payments?f.when=today" },
            { label: "Collected this month", value: paidSince(startOf("month")!), kind: "money" as const, href: "/admin/payments?f.when=month" },
            { label: "Failed payments", value: failedPayments, href: "/admin/payments?f.state=failed" },
          ]
        : []),
      { label: "Failed emails", value: failedMails, href: "/admin/emails?f.state=failed" },
      ...(seesSecurity ? [{ label: "Open alerts", value: openAlerts, href: "/admin/alerts?f.state=open" }] : []),
    ];

    const attention: Attention[] = [];
    const add = (count: number, words: string, href: string, tone: Attention["tone"] = "warn") => {
      if (count > 0) attention.push({ text: words, href, tone });
    };
    add(openAlerts, `${many(openAlerts, "alert is", "alerts are")} open`, "/admin/alerts?f.state=open", "bad");
    const mismatches = seesMoney ? findMismatches().length : 0;
    add(mismatches, `${many(mismatches, "payment record does", "payment records do")} not fit together`, "/admin/mismatches", "bad");
    const waiting = state.organizers.filter((o) => o.approval === "waiting" && o.accountRole !== "volunteer").length;
    add(waiting, `${many(waiting, "organiser waits", "organisers wait")} for approval`, "/admin/organisers?f.approval=waiting");
    const squads = state.teams.filter((t) => admissionOf(t) === "waiting").length;
    add(squads, `${many(squads, "squad waits", "squads wait")} for an answer`, "/admin/registrations?f.place=waiting");
    if (seesMoney) {
      const refunds = state.refunds.filter((r) => r.status === "to_send").length;
      add(refunds, `${many(refunds, "refund has", "refunds have")} not been sent by the organiser`, "/admin/refunds?f.state=to_send");
      const unchecked = payments.filter((p) => p.state === "pending").length;
      add(unchecked, `${many(unchecked, "payment waits", "payments wait")} for a check by the organiser`, "/admin/payments?f.state=pending");
      add(failedPayments, `${many(failedPayments, "payment", "payments")} failed`, "/admin/payments?f.state=failed");
      const disputed = payments.filter((p) => p.state === "disputed").length;
      add(disputed, `${many(disputed, "payment is", "payments are")} disputed`, "/admin/payments?f.state=disputed", "bad");
    }
    add(failedMails, `${many(failedMails, "email", "emails")} could not be sent`, "/admin/emails?f.state=failed");
    if (mayStaff(staff, "judging.read")) {
      const late = state.events.filter((e) => stageOf(e) === "judging" && judgingProgress(e.id).some((j) => j.done < j.given)).length;
      add(late, `${many(late, "event has", "events have")} judges who are not finished`, "/admin/judging?f.results=open");
      const final = state.events.filter((e) => state.finalizedLeaderboards[e.id] && !e.resultsPublishedAt).length;
      add(final, `${many(final, "event has", "events have")} final results that are not published`, "/admin/judging?f.results=final");
    }

    const counts = new Map<string, number>();
    for (const t of state.teams) counts.set(dayOf(t.registeredAt), (counts.get(dayOf(t.registeredAt)) || 0) + 1);
    const days = Array.from({ length: 14 }, (_, i) => {
      const day = dayOf(Date.now() - (13 - i) * 86_400_000);
      return { day, count: counts.get(day) || 0 };
    });
    return { figures, attention, days };
  });
}
