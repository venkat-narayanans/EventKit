import type { CertificateVerificationRecord, Event, OrganizerAccount, RegisteredTeam } from "@/types";
import { admissionOf, stageOf } from "../eventStage";
import type { StaffSession } from "../staff";
import { mayStaff } from "../staff";
import type { OfferedAction } from "./table";

/** What the panel offers for a record, and the exact words before it happens. The server checks each again. */

type Who = Pick<StaffSession, "role">;
const REASON = { name: "reason", label: "Reason, for the log", kind: "text" as const };

export function eventOffers(event: Event, staff: Who): OfferedAction[] {
  if (!mayStaff(staff, "events.manage")) return [];
  const target = event.id;
  const stage = stageOf(event);
  const offers: OfferedAction[] = [];
  if (stage === "draft" || stage === "archived") {
    offers.push({
      name: "event.publish",
      label: stage === "draft" ? "Publish" : "Bring back",
      title: `Show ${event.title} to students?`,
      text: "Students of this organiser can find the event and register until its closing date.",
      button: "Show to students",
      done: "Students can see the event.",
      target,
    });
  }
  if (event.pausedAt) {
    offers.push({
      name: "event.resume",
      label: "End the pause",
      title: `Let students register for ${event.title} again?`,
      text: "Registration works as before, until its closing date.",
      button: "End the pause",
      done: "Registration is open again.",
      target,
    });
  } else if (stage !== "archived") {
    offers.push({
      name: "event.pause",
      label: "Pause",
      title: `Pause ${event.title}?`,
      text: "Nobody can register until you end the pause. Squads that are registered keep their place, and the organiser sees the reason.",
      button: "Pause registration",
      done: "Registration is paused.",
      target,
      fields: [REASON],
    });
  }
  if (stage !== "archived") {
    offers.push({
      name: "event.archive",
      label: "Archive",
      title: `Archive ${event.title}?`,
      text: "Students who are not registered no longer see it. Nothing is deleted, and you can bring it back.",
      button: "Archive",
      done: "The event is archived.",
      target,
      fields: [REASON],
    });
  }
  return offers;
}

export function organizerOffers(organizer: OrganizerAccount, staff: Who): OfferedAction[] {
  if (organizer.accountRole === "volunteer" || !mayStaff(staff, "organizers.decide")) return [];
  const who = [organizer.name, organizer.institution].filter(Boolean).join(", ");
  const approval = organizer.approval || "approved";
  const offers: OfferedAction[] = [];
  if (approval !== "approved") {
    offers.push({
      name: "organizer.approve",
      label: "Approve",
      title: `Approve ${who}?`,
      text: "Students can see and join this organiser's published events from now on.",
      button: "Approve",
      done: "The organiser is approved.",
      target: organizer.id,
    });
  }
  if (approval !== "declined") {
    offers.push({
      name: "organizer.decline",
      label: approval === "approved" ? "Take approval back" : "Decline",
      title: `${approval === "approved" ? "Take back the approval of" : "Decline"} ${who}?`,
      text: "Students no longer see this organiser's events. Registered squads keep their passes, and the organiser can still sign in.",
      button: approval === "approved" ? "Take approval back" : "Decline",
      done: "Students no longer see this organiser's events.",
      target: organizer.id,
      fields: [REASON],
    });
  }
  return offers;
}

export function registrationOffers(team: RegisteredTeam, staff: Who): OfferedAction[] {
  if (!mayStaff(staff, "registrations.manage")) return [];
  const admission = admissionOf(team);
  if (admission === "cancelled") return [];
  const offers: OfferedAction[] = [];
  const add = (decision: "approved" | "waitlisted" | "declined", label: string, text: string, done: string) =>
    offers.push({
      name: "registration.decide",
      label,
      title: `${label}: ${team.teamName}?`,
      text,
      button: label,
      done,
      target: team.id,
      values: { decision },
    });
  if (admission !== "approved") add("approved", "Approve", "The squad gets a place, if one is free, and its pass works.", "The squad has a place.");
  if (admission !== "waitlisted" && team.paymentStatus !== "verified") {
    add("waitlisted", "Put on the waitlist", "The squad loses its place and its pass stops working until it is approved.", "The squad is on the waitlist.");
  }
  if (admission !== "declined" && team.paymentStatus !== "verified") {
    add("declined", "Decline", "The squad has no place and its pass does not work. You can still approve it later.", "The registration is declined.");
  }
  offers.push({
    name: "registration.cancel",
    label: "Cancel registration",
    title: `Cancel the registration of ${team.teamName}?`,
    text: `The pass stops working and the place becomes free. This cannot be undone.${team.paymentStatus === "verified" ? " Money is not sent back by this. Record a refund too." : ""}`,
    button: "Cancel registration",
    done: "The registration is cancelled.",
    target: team.id,
    fields: [REASON],
  });
  return offers;
}

export function paymentOffers(team: RegisteredTeam, leftPaise: number, staff: Who): OfferedAction[] {
  if (!mayStaff(staff, "payments.refund")) return [];
  const offers: OfferedAction[] = [];
  if (leftPaise > 0) {
    offers.push({
      name: "payment.refund",
      label: "Refund",
      title: `Refund ${team.teamName}?`,
      text: "This writes the refund down and tells the organiser to send the money from their own UPI app. No money moves by itself, because the organiser has it.",
      button: "Record the refund",
      done: "The refund is recorded. The organiser now has to send it.",
      target: team.id,
      fields: [{ name: "amount", label: "Amount in rupees", kind: "money", value: String(leftPaise / 100) }, { ...REASON, label: "Reason" }],
    });
  }
  if (team.paymentStatus === "verified") {
    offers.push({
      name: team.disputedAt ? "payment.disputeEnd" : "payment.dispute",
      label: team.disputedAt ? "End the dispute" : "Mark as disputed",
      title: `${team.disputedAt ? "End the dispute about" : "Mark"} ${team.teamName}${team.disputedAt ? "" : "'s payment as disputed"}?`,
      text: team.disputedAt ? "The payment counts as before." : "The payment shows up as disputed until you end it. The squad keeps its pass.",
      button: team.disputedAt ? "End the dispute" : "Mark as disputed",
      done: team.disputedAt ? "The dispute is over." : "The payment is marked as disputed.",
      target: team.id,
      fields: [REASON],
    });
  }
  return offers;
}

export function certificateOffers(cert: CertificateVerificationRecord, staff: Who): OfferedAction[] {
  if (!mayStaff(staff, "certificates.manage")) return [];
  return [
    {
      name: "certificate.correct",
      label: "Correct the name",
      title: "Correct this certificate?",
      text: "The public check page shows the new name at once. A copy that was downloaded before keeps the old name.",
      button: "Save",
      done: "The certificate is corrected.",
      target: cert.certificateCode,
      fields: [
        { name: "name", label: "Name", kind: "text", value: cert.recipientName },
        { name: "role", label: "Role", kind: "text", value: cert.leaderboardPlace || cert.awardRole },
      ],
    },
    cert.revokedAt
      ? {
          name: "certificate.reinstate",
          label: "Make valid again",
          title: `Make the certificate of ${cert.recipientName} valid again?`,
          text: "The public check page shows it as valid.",
          button: "Make valid",
          done: "The certificate is valid again.",
          target: cert.certificateCode,
        }
      : {
          name: "certificate.revoke",
          label: "Revoke",
          title: `Revoke the certificate of ${cert.recipientName}?`,
          text: "Anyone who checks it sees that it is revoked. You can make it valid again.",
          button: "Revoke",
          done: "The certificate is revoked.",
          target: cert.certificateCode,
          fields: [REASON],
        },
  ];
}
