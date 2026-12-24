import type { MessageAudience } from "@/types";

/** Who a message can go to. Kept apart from the server's code, because screens use it too. */
export const AUDIENCE_LABELS: Record<MessageAudience, string> = {
  everyone: "Everyone who registered",
  approved: "Squads with a place",
  waitlisted: "Squads on the waitlist",
  not_submitted: "Squads that have not handed in",
  winners: "Winners (first three places)",
  unpaid: "Squads that have not paid",
};
