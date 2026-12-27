import type {
  Coupon,
  CertificateVerificationRecord,
  CheckpointScan,
  Event,
  EventAlert,
  EventCheckpoint,
  JudgeAssignment,
  JudgeScore,
  MatchmakingProfile,
  MentorTicket,
  MilestoneSubmission,
  OrganizerAccount,
  ParticipantAccount,
  QueuedOfflineScan,
  RegisteredTeam,
  RubricDimension,
  SponsorBounty,
  TeamJoinRequest,
  TeamMember,
} from "@/types";
import {
  emailTeam,
  findCoupon,
  isCouponOverUsed,
  isOverCapacity,
  notePayment,
  performEventAction,
  readAnswers,
  whyNoRegistration,
} from "./eventActions";
import { cleanEvent } from "./eventFields";
import { ADMISSION_LABELS, admissionOf, isAdmitted, isHandInClosed } from "./eventStage";
import { newId, newTicketId } from "./ids";
import { canJudgeAccessTeam } from "./judgingAccess";
import { calculateWeightedScore } from "./normalization";
import {
  canVolunteerPerformWorkspaceAction,
  getWorkspaceOwnerId,
  hasPermission,
} from "./permissions";
import { isValidEmail, stripControlChars } from "./security";
import { isSafeHttpUrl } from "./serverSecurity";
import {
  feeOf,
  isPaymentDecision,
  MAX_FEE_RUPEES,
  mayEnter,
  paysOnline,
  readUpiReference,
  type PaymentDecision,
} from "./teamFee";
import {
  addServerEventAlert,
  checkInServerTeamMembers,
  countPlacesTaken,
  createServerJoinRequest,
  deleteServerCheckpoint,
  deleteServerEvent,
  deleteServerRubric,
  deleteServerSponsorBounty,
  getServerWorkspace,
  isReferenceTaken,
  isServerMemberPresent,
  mergeClientWorkspace,
  participantOwnsTeam,
  registerServerTeam,
  removeServerTeam,
  saveState,
  respondServerJoinRequest,
  revokeServerCertificate,
  setServerJudgeAssignments,
  setServerLeaderboardFinalized,
  setServerMemberPresence,
  setServerPaymentStatus,
  submitServerJudgeScore,
  submitServerMilestone,
  syncServerCheckpointScans,
  ticketProvesTeam,
  upsertServerCertificateIndex,
  upsertServerCheckpoint,
  upsertServerEvent,
  upsertServerMatchmakingProfile,
  upsertServerMentorTicket,
  upsertServerRubric,
  upsertServerSponsorBounty,
  wasDeleted,
  withServerFee,
  type ClientWorkspacePayload,
} from "./serverStore";
import { submissionKey } from "./workspaceRecords";

/**
 * The rules for every change to a workspace: who may do it, and what the server
 * decides for itself instead of trusting the browser.
 */

export interface WorkspaceActor {
  organizer: Omit<OrganizerAccount, "password"> | null;
  participant: Omit<ParticipantAccount, "password"> | null;
}

export interface WorkspaceActionBody {
  action?: string;
  event?: Event;
  eventId?: string;
  team?: RegisteredTeam;
  teamId?: string;
  /** Pass number, which proves a student belongs to the squad without a login. */
  ticketId?: string;
  memberId?: string;
  presentMemberIds?: string[];
  checkedIn?: boolean;
  present?: boolean;
  paymentStatus?: PaymentDecision;
  submission?: MilestoneSubmission;
  rubric?: RubricDimension;
  rubricId?: string;
  judgeScore?: JudgeScore;
  finalized?: boolean;
  certificates?: CertificateVerificationRecord[];
  certificateCode?: string;
  revocationReason?: string;
  checkpoint?: EventCheckpoint;
  checkpointId?: string;
  scan?: CheckpointScan;
  scans?: Array<CheckpointScan | QueuedOfflineScan>;
  assignments?: JudgeAssignment[];
  coiEnabled?: boolean;
  ticket?: MentorTicket;
  profile?: MatchmakingProfile;
  joinRequest?: TeamJoinRequest;
  requestId?: string;
  requestStatus?: "ACCEPTED" | "DECLINED";
  bounty?: SponsorBounty;
  bountyId?: string;
  alert?: EventAlert;
  workspace?: ClientWorkspacePayload;
  stage?: string;
  published?: boolean;
  decision?: string;
  reason?: string;
  /** The person is on their own squad's page, not in the organiser's workspace. */
  asStudent?: boolean;
  renew?: boolean;
  inviteCode?: string;
  couponCode?: string;
  coupon?: Partial<Coupon> & { eventId: string };
  refundId?: string;
  amountPaise?: number;
  message?: { eventId?: string; audience?: string; subject?: string; body?: string; sendAt?: string };
  messageId?: string;
  reference?: string;
}

export interface ActionResult {
  status: number;
  body: { ok: boolean; error?: string; [key: string]: unknown };
  /**
   * Runs after the save, against fresh data. Two servers can each take the last
   * free place at the same moment; this withdraws the one that went over.
   */
  recheck?: () => ActionResult | null;
}

const ok = (extra: Record<string, unknown> = {}): ActionResult => ({
  status: 200,
  body: { ok: true, ...extra },
});
const refuse = (status: number, error: string): ActionResult => ({
  status,
  body: { ok: false, error },
});

const ID_PATTERN = /^[\w.:@-]{1,160}$/;
const validId = (id: unknown): id is string => typeof id === "string" && ID_PATTERN.test(id);
const text = (value: unknown, max: number) =>
  stripControlChars(typeof value === "string" ? value : "", max);
const longText = (value: unknown, max: number) =>
  (typeof value === "string" ? value : "").replace(/\u0000/g, "").trim().slice(0, max);

/** Returns a refusal, or null when the organizer or volunteer may do this here. */
export function checkStaffAccess(
  actor: WorkspaceActor,
  action: string,
  eventId: string | undefined
): ActionResult | null {
  const organizer = actor.organizer;
  if (!organizer) return refuse(401, "Please sign in as an organizer to do this.");

  const role = canVolunteerPerformWorkspaceAction(organizer, action);
  if (!role.allowed) return refuse(403, role.error || "Forbidden for volunteer role.");
  if (!eventId) return refuse(400, "Missing event.");

  const event = getServerWorkspace().events.find((e) => e.id === eventId);
  if (!event) return refuse(404, "This event no longer exists.");
  if (event.ownerId !== getWorkspaceOwnerId(organizer)) {
    return refuse(403, "This event belongs to another workspace.");
  }
  if (
    organizer.accountRole === "volunteer" &&
    organizer.assignedEventIds?.length &&
    !organizer.assignedEventIds.includes(eventId)
  ) {
    return refuse(403, "You are not assigned to this event.");
  }
  return null;
}

function findTeam(teamId?: string): RegisteredTeam | undefined {
  return teamId ? getServerWorkspace().teams.find((t) => t.id === teamId) : undefined;
}

function isSquadMember(actor: WorkspaceActor, team: RegisteredTeam, ticketId?: string) {
  return participantOwnsTeam(team, actor.participant) || ticketProvesTeam(team, ticketId);
}

function cleanMembers(team: RegisteredTeam, keepPresence: boolean): TeamMember[] {
  const seen = new Set<string>();
  return (Array.isArray(team.members) ? team.members : [])
    .filter((m) => m && text(m.name, 120))
    .map((m, index) => {
      let id = validId(m.id) ? m.id : `m${index + 1}`;
      if (seen.has(id)) id = `${id}-${index + 1}`;
      seen.add(id);
      const email = text(m.email, 160).toLowerCase();
      return {
        id,
        name: text(m.name, 120),
        email: isValidEmail(email) ? email : "",
        college: text(m.college, 160),
        role: m.role === "lead" ? ("lead" as const) : ("member" as const),
        present: keepPresence && Boolean(m.present),
      };
    });
}

function registerTeam(body: WorkspaceActionBody, actor: WorkspaceActor): ActionResult {
  const incoming = body.team;
  if (!validId(incoming?.id) || !validId(incoming?.eventId)) {
    return refuse(400, "Invalid team registration payload.");
  }
  const state = getServerWorkspace();
  const event = state.events.find((e) => e.id === incoming.eventId);
  if (!event) return refuse(404, "This event no longer exists.");

  const isStaff = incoming.registrationSource === "on_spot";
  if (isStaff) {
    const denied = checkStaffAccess(actor, "registerTeam", event.id);
    if (denied) return denied;
    if (event.stage === "archived") return refuse(403, "This event is archived.");
  }

  const leaderEmail = text(incoming.leaderEmail, 160).toLowerCase();
  const teamName = text(incoming.teamName, 120);
  const leaderName = text(incoming.leaderName, 120);
  if (!teamName || !leaderName || !isValidEmail(leaderEmail)) {
    return refuse(400, "Enter a team name, a leader name and a valid leader email.");
  }

  // The same request sent twice, for example after a lost connection.
  const existing = state.teams.find((t) => t.id === incoming.id);
  if (existing) {
    return existing.eventId === event.id && existing.leaderEmail.toLowerCase() === leaderEmail
      ? ok({ team: existing })
      : refuse(409, "This registration number is already used. Please register again.");
  }

  const collegeName = text(incoming.collegeName, 160);
  let members = cleanMembers(incoming, false);
  if (members.length === 0) {
    members = [
      {
        id: "m1",
        name: leaderName,
        email: leaderEmail,
        college: collegeName,
        role: "lead",
        present: false,
      },
    ];
  }

  const maxMembers = Math.max(1, event.teamSizeMax || 1);
  if (members.length > maxMembers) {
    return refuse(400, `A squad can have at most ${maxMembers} members for this event.`);
  }

  let utrNumber = text(incoming.utrNumber, 40);
  let paymentStatus: RegisteredTeam["paymentStatus"] = "free";
  let admission: RegisteredTeam["admission"];
  let discount = 0;
  let couponCode = "";
  let answers: RegisteredTeam["answers"];
  if (isStaff) {
    if (event.isPaid) {
      const isOwner = actor.organizer?.accountRole !== "volunteer";
      paymentStatus =
        incoming.paymentStatus === "verified" || (incoming.paymentStatus === "free" && isOwner)
          ? incoming.paymentStatus
          : "pending";
      const reference = readUpiReference(utrNumber);
      if (reference && isReferenceTaken(event.ownerId, reference, incoming.id)) {
        return refuse(409, "This payment reference was already used for another squad.");
      }
    }
  } else {
    const closed = whyNoRegistration(event);
    if (closed) return refuse(403, closed);
    const minMembers = Math.max(1, event.teamSizeMin || 1);
    if (members.length < minMembers) {
      return refuse(400, `A squad needs at least ${minMembers} members for this event.`);
    }
    const isFull = event.maxTeams > 0 && countPlacesTaken(event) >= event.maxTeams;
    if (isFull && !event.hasWaitlist) return refuse(409, "This event is full.");
    if (isFull) admission = "waitlisted";
    else if (event.needsApproval) admission = "waiting";
    const read = readAnswers(event, incoming.answers);
    if (!read.ok) return refuse(400, read.error);
    answers = read.answers;
    if (event.isPaid) paymentStatus = "pending";
    if (event.isPaid && text(incoming.couponCode, 40)) {
      const found = findCoupon(event, incoming.couponCode);
      if (!found.ok) return refuse(409, found.error);
      discount = found.discount;
      couponCode = found.coupon.code;
      if (feeOf({ discount }, event) === 0) paymentStatus = "free";
    }
    // Squads register first and pay after. Older app versions send the reference right away.
    if (admission) utrNumber = "";
    if (event.isPaid && !paysOnline(event) && utrNumber) {
      const reference = readUpiReference(utrNumber);
      if (!reference) return refuse(400, "Enter the 12-digit reference number of your payment.");
      utrNumber = reference;
      if (isReferenceTaken(event.ownerId, reference, incoming.id)) return refuse(409, "This payment reference was already used for another squad.");
    }
  }

  const wanted = text(incoming.ticketId, 40).toUpperCase();
  const longEnough = isStaff ? /^CF-TKT-[A-Z0-9]{4,20}$/ : /^CF-TKT-[A-Z0-9]{10,20}$/;
  const taken = state.teams.some((t) => t.ticketId.toUpperCase() === wanted);
  const team: RegisteredTeam = {
    id: incoming.id,
    eventId: event.id,
    ...(!isStaff && actor.participant ? { participantId: actor.participant.id } : {}),
    registrationSource: isStaff ? "on_spot" : "portal",
    teamName,
    leaderName,
    leaderEmail,
    collegeName,
    members,
    ticketId: longEnough.test(wanted) && !taken ? wanted : newTicketId(),
    paymentStatus,
    ...(event.isPaid && utrNumber && (isStaff || !paysOnline(event)) ? { utrNumber } : {}),
    ...(isStaff && paymentStatus === "verified"
      ? { paymentConfirmed: { by: "person" as const, name: actor.organizer?.name || "", at: new Date().toISOString() } }
      : {}),
    registeredAt: new Date().toISOString(),
    checkedIn: false,
    ...(admission ? { admission } : {}),
    ...(answers ? { answers } : {}),
    ...(couponCode ? { couponCode, discount } : {}),
    ...(event.tracks?.some((t) => t.id === incoming.trackId) ? { trackId: incoming.trackId } : {}),
  };
  registerServerTeam(team);
  if (event.isPaid) notePayment({ teamId: team.id, eventId: event.id, what: "Registered", by: team.leaderName });
  if (!isStaff) {
    emailTeam(
      team,
      "registered",
      admission ? "registration received" : "you are registered",
      admission === "waitlisted"
        ? `${team.teamName} is on the waitlist. You hear from us when a place becomes free.`
        : admission === "waiting"
        ? `The organiser looks at every registration. You hear from us when they decide about ${team.teamName}.`
        : `${team.teamName} is registered.${paymentStatus === "pending" ? " Pay the entry fee to get your pass." : ` Your pass number is ${team.ticketId}.`}`
    );
  }

  return {
    ...ok({ team }),
    recheck: () => {
      if (isStaff) return null;
      if (couponCode && isCouponOverUsed(team)) {
        removeServerTeam(team.id);
        return refuse(409, "This coupon was just used up. Register again without it.");
      }
      if (admission || !isOverCapacity(event, team.id)) return null;
      removeServerTeam(team.id);
      return refuse(409, "This event just filled up. Please try again in a moment.");
    },
  };
}

function submitMilestone(body: WorkspaceActionBody, actor: WorkspaceActor): ActionResult {
  const sub = body.submission;
  if (!validId(sub?.id) || !sub?.teamId) return refuse(400, "Invalid milestone payload.");
  if (
    !isSafeHttpUrl(sub.githubRepoUrl) ||
    !isSafeHttpUrl(sub.liveDemoUrl) ||
    !isSafeHttpUrl(sub.presentationDeckUrl) ||
    !isSafeHttpUrl(sub.videoUrl)
  ) {
    return refuse(400, "Submission URLs must use http:// or https://.");
  }
  const team = findTeam(sub.teamId);
  if (!team) return refuse(404, "Register your squad before submitting.");

  const event = getServerWorkspace().events.find((e) => e.id === team.eventId);
  if (!event) return refuse(404, "This event no longer exists.");
  const phase = event.phases?.find((p) =>
    sub.phaseId ? p.id === sub.phaseId : p.order === sub.phase
  );

  if (isSquadMember(actor, team, body.ticketId)) {
    if (!isAdmitted(team)) return refuse(403, "Your squad has no place in this event yet.");
    if (sub.phaseId && !phase) return refuse(404, "This submission phase no longer exists.");
    if (isHandInClosed(event, phase)) {
      return refuse(403, "The deadline for this phase has passed.");
    }
  } else {
    const denied = checkStaffAccess(actor, "submitMilestone", team.eventId);
    if (denied) {
      return actor.organizer
        ? denied
        : refuse(401, "Sign in with an email that is on this squad to submit.");
    }
  }

  const isDraft = Boolean(sub.isDraft);
  const fileIds = (Array.isArray(sub.fileIds) ? sub.fileIds : [])
    .filter((id) => getServerWorkspace().storedFiles.some((f) => f.id === id && f.teamId === team.id))
    .slice(0, 5);
  const links = [sub.githubRepoUrl, sub.liveDemoUrl, sub.presentationDeckUrl, sub.videoUrl].map((v) => text(v, 500));
  if (!isDraft && !links.some(Boolean) && fileIds.length === 0) return refuse(400, "Add at least one link or file.");
  const saved = getServerWorkspace().submissions.find(
    (s) => submissionKey(s) === submissionKey({ teamId: team.id, phase: phase?.order ?? (Number(sub.phase) || 1), phaseId: phase?.id, isDraft })
  );
  // What was handed in before stays readable, with its time.
  const versions =
    saved && !isDraft
      ? [
          {
            savedAt: saved.submittedAt,
            problemStatement: saved.problemStatement,
            githubRepoUrl: saved.githubRepoUrl,
            liveDemoUrl: saved.liveDemoUrl,
            presentationDeckUrl: saved.presentationDeckUrl,
            videoUrl: saved.videoUrl,
            submissionNotes: saved.submissionNotes,
            fileIds: saved.fileIds,
          },
          ...(saved.versions || []),
        ].slice(0, 20)
      : undefined;
  submitServerMilestone({
    id: sub.id,
    teamId: team.id,
    teamName: team.teamName,
    ...(actor.participant ? { participantId: actor.participant.id } : {}),
    eventId: team.eventId,
    phase: phase?.order ?? (Number(sub.phase) || 1),
    ...(phase ? { phaseId: phase.id, phaseTitle: phase.title } : {}),
    problemStatement: longText(sub.problemStatement, 2000),
    submissionNotes: longText(sub.submissionNotes, 4000) || undefined,
    techStack: (Array.isArray(sub.techStack) ? sub.techStack : [])
      .slice(0, 20)
      .map((t) => text(t, 60)),
    githubRepoUrl: text(sub.githubRepoUrl, 500),
    liveDemoUrl: text(sub.liveDemoUrl, 500) || undefined,
    presentationDeckUrl: text(sub.presentationDeckUrl, 500) || undefined,
    commitsCount: Math.max(0, Number(sub.commitsCount) || 0),
    submittedAt: new Date().toISOString(),
    videoUrl: text(sub.videoUrl, 500) || undefined,
    ...(event.tracks?.some((t) => t.id === sub.trackId) ? { trackId: sub.trackId } : {}),
    ...(fileIds.length > 0 ? { fileIds } : {}),
    ...(isDraft ? { isDraft } : {}),
    ...(versions ? { versions } : {}),
  });
  return ok();
}

function submitJudgeScore(body: WorkspaceActionBody, actor: WorkspaceActor): ActionResult {
  const score = body.judgeScore;
  if (!validId(score?.id) || !score?.eventId || !score?.teamId) {
    return refuse(400, "Invalid judge score payload.");
  }
  const denied = checkStaffAccess(actor, "submitJudgeScore", score.eventId);
  if (denied) return denied;
  const state = getServerWorkspace();
  const team = findTeam(score.teamId);
  if (!team || team.eventId !== score.eventId) return refuse(404, "This squad no longer exists.");

  if (state.finalizedLeaderboards[score.eventId]) {
    return refuse(409, "The results are final. The organiser has to unlock them first.");
  }
  const access = canJudgeAccessTeam({
    user: actor.organizer,
    eventId: score.eventId,
    team,
    assignments: state.judgeAssignments,
    isCollegeChecked: state.coiEnabledByEvent[score.eventId],
  });
  if (!access.allowed) {
    return refuse(403, access.reason || "Judge access blocked for this team.");
  }

  const scores: Record<string, number> = {};
  for (const [id, value] of Object.entries(score.scores || {})) {
    if (validId(id) && Number.isFinite(Number(value))) scores[id] = Number(value);
  }
  // The total is worked out here, so a changed browser cannot send its own.
  const rubrics = state.rubrics.filter((r) => r.eventId === score.eventId);
  const total =
    rubrics.length > 0 ? calculateWeightedScore(scores, rubrics) : Number(score.totalRaw) || 0;
  const totalRaw = Math.min(100, Math.max(0, total));

  const saved: JudgeScore = {
    id: score.id,
    eventId: score.eventId,
    teamId: team.id,
    teamName: team.teamName,
    // A volunteer judge scores under their own name, never under a colleague's.
    judgeName:
      actor.organizer?.accountRole === "volunteer"
        ? actor.organizer.name
        : text(score.judgeName, 120) || actor.organizer?.name || "Jury Panel",
    ...(actor.organizer?.accountRole === "volunteer" ? { judgeId: actor.organizer.id } : {}),
    scores,
    totalRaw,
    normalizedScore: totalRaw,
    feedback: longText(score.feedback, 2000) || undefined,
    ...(actor.organizer?.accountRole === "volunteer" && longText(score.privateNotes, 2000)
      ? { privateNotes: longText(score.privateNotes, 2000) }
      : {}),
    evaluatedAt: new Date().toISOString(),
  };
  submitServerJudgeScore(saved);
  return ok({ judgeScore: saved });
}

/** After a criterion changes, earlier marks count with the new weights too. Final results stay as they are. */
function recountScores(eventId: string): void {
  const state = getServerWorkspace();
  const rubrics = state.rubrics.filter((r) => r.eventId === eventId);
  if (state.finalizedLeaderboards[eventId] || rubrics.length === 0) return;
  let isChanged = false;
  const judgeScores = state.judgeScores.map((s) => {
    if (s.eventId !== eventId || Object.keys(s.scores).length === 0) return s;
    const totalRaw = calculateWeightedScore(s.scores, rubrics);
    if (totalRaw === s.totalRaw) return s;
    isChanged = true;
    return { ...s, totalRaw, normalizedScore: totalRaw };
  });
  if (isChanged) saveState({ ...state, judgeScores });
}

const BATCH_TYPES: CertificateVerificationRecord["batchType"][] = ["participation", "winner", "judge", "mentor", "volunteer"];

function syncCertificates(body: WorkspaceActionBody, actor: WorkspaceActor): ActionResult {
  const list = (Array.isArray(body.certificates) ? body.certificates : []).slice(0, 5000);
  const state = getServerWorkspace();
  const byCode = new Map(state.certificateIndex.map((c) => [c.certificateCode.toUpperCase(), c]));
  const records: CertificateVerificationRecord[] = [];
  for (const eventId of Array.from(new Set(list.map((c) => c?.eventId)))) {
    const denied = checkStaffAccess(actor, "syncCertificateIndex", eventId);
    if (denied) return denied;
  }
  for (const cert of list) {
    if (!validId(cert.certificateCode)) return refuse(400, "Invalid certificate number.");
    const code = cert.certificateCode.toUpperCase();
    const existing = byCode.get(code);
    if (existing && existing.eventId !== cert.eventId) {
      return refuse(
        409,
        `Certificate number ${code} already belongs to another event. Generate the batch again.`
      );
    }
    const event = state.events.find((e) => e.id === cert.eventId);
    records.push({
      id: text(cert.id, 200),
      eventId: cert.eventId,
      eventTitle: event?.title || text(cert.eventTitle, 200),
      batchType: BATCH_TYPES.includes(cert.batchType) ? cert.batchType : "participation",
      recipientName: text(cert.recipientName, 160),
      teamName: text(cert.teamName, 160),
      collegeName: text(cert.collegeName, 200),
      awardRole: text(cert.awardRole, 200),
      projectTitle: text(cert.projectTitle, 300) || undefined,
      leaderboardPlace: text(cert.leaderboardPlace, 160) || undefined,
      certificateCode: code,
      verificationHash: text(cert.verificationHash, 120),
      issueDate: text(cert.issueDate, 60),
      // Generating a batch again must not quietly undo a revocation.
      revokedAt: existing?.revokedAt,
      revocationReason: existing?.revocationReason,
    });
  }
  upsertServerCertificateIndex(records);
  return ok({ count: records.length });
}

const notPaid = (team: RegisteredTeam) =>
  isAdmitted(team)
    ? `${team.teamName} has not paid yet. Confirm the payment first.`
    : `${team.teamName} has no place: ${ADMISSION_LABELS[admissionOf(team)].toLowerCase()}.`;

function recordScans(body: WorkspaceActionBody, actor: WorkspaceActor): ActionResult {
  const incoming = (body.scans || (body.scan ? [body.scan] : [])).slice(0, 2000);
  const accepted: Array<CheckpointScan | QueuedOfflineScan> = [];
  let refusedCount = 0;
  let firstError: ActionResult | null = null;
  for (const scan of incoming) {
    const team = findTeam(scan?.teamId);
    const denied = checkStaffAccess(actor, "recordCheckpointScan", scan?.eventId);
    const ticket = scan && ("attendeeId" in scan ? scan.attendeeId : scan.ticketId);
    if (
      denied ||
      !team ||
      team.eventId !== scan.eventId ||
      !validId(scan.clientScanId) ||
      (ticket || "").toUpperCase() !== team.ticketId.toUpperCase()
    ) {
      firstError = firstError || denied || refuse(400, "This pass does not match a squad.");
      refusedCount += 1;
      continue;
    }
    if (!mayEnter(team)) {
      firstError = firstError || refuse(409, notPaid(team));
      refusedCount += 1;
      continue;
    }
    accepted.push({
      ...scan,
      teamName: team.teamName,
      scannedByUserId: actor.organizer?.id,
    });
  }
  if (accepted.length === 0 && firstError) return firstError;
  const { addedCount, skippedDuplicates } = syncServerCheckpointScans(accepted);
  return ok({ addedCount, skippedDuplicates, refusedCount });
}

function mentorTicket(body: WorkspaceActionBody, actor: WorkspaceActor): ActionResult {
  const ticket = body.ticket;
  if (!validId(ticket?.id)) return refuse(400, "Invalid mentor ticket payload.");
  const existing = getServerWorkspace().mentorTickets.find((t) => t.id === ticket.id);

  if (body.action === "createMentorTicket") {
    if (existing) return ok();
    const team = findTeam(ticket.teamId);
    if (!team) return refuse(404, "Register your squad before asking for a mentor.");
    if (!isSquadMember(actor, team, body.ticketId)) {
      const denied = checkStaffAccess(actor, "createMentorTicket", team.eventId);
      if (denied) return denied;
    }
    upsertServerMentorTicket({
      id: ticket.id,
      eventId: team.eventId,
      teamId: team.id,
      teamName: team.teamName,
      tableLocation: text(ticket.tableLocation, 120) || "Table 1",
      topicTag: text(ticket.topicTag, 60) || "General",
      description: longText(ticket.description, 2000),
      status: "OPEN",
      createdAt: new Date().toISOString(),
    });
    return ok();
  }

  if (!existing) return refuse(404, "This mentor ticket no longer exists.");
  const denied = checkStaffAccess(actor, body.action || "", existing.eventId);
  if (denied) return denied;
  const now = new Date().toISOString();
  if (body.action === "claimMentorTicket") {
    if (existing.status === "RESOLVED") return refuse(409, "This ticket is already resolved.");
    if (existing.status === "CLAIMED" && existing.claimedByMentorId !== actor.organizer?.id) {
      return refuse(409, `${existing.claimedByMentorName || "Another mentor"} already claimed this.`);
    }
    upsertServerMentorTicket({
      ...existing,
      status: "CLAIMED",
      claimedByMentorId: actor.organizer?.id,
      claimedByMentorName: text(ticket.claimedByMentorName, 120) || actor.organizer?.name,
      claimedAt: existing.claimedAt || now,
    });
  } else {
    upsertServerMentorTicket({
      ...existing,
      status: "RESOLVED",
      resolvedAt: existing.resolvedAt || now,
    });
  }
  return ok();
}

export function performWorkspaceAction(
  body: WorkspaceActionBody,
  actor: WorkspaceActor
): ActionResult {
  const state = getServerWorkspace();
  const action = body.action || "";
  const staff = (eventId?: string) => checkStaffAccess(actor, action, eventId);

  switch (action) {
    case "upsertEvent": {
      const event = body.event;
      if (!validId(event?.id) || !event?.title) return refuse(400, "Invalid event payload.");
      const existing = state.events.find((e) => e.id === event.id);
      if (existing) {
        const denied = staff(event.id);
        if (denied) return denied;
        // An older edit that arrives late, for example from a device that was offline.
        if (event.updatedAt && existing.updatedAt && event.updatedAt < existing.updatedAt) {
          return ok({ stale: true });
        }
      } else {
        if (!actor.organizer) return refuse(401, "Please sign in as an organizer to do this.");
        const role = canVolunteerPerformWorkspaceAction(actor.organizer, action);
        if (!role.allowed) return refuse(403, role.error || "Forbidden for volunteer role.");
        if (state.deletedEventIds.includes(event.id)) {
          return refuse(410, "This event was deleted on another device.");
        }
        if (
          actor.organizer.accountRole === "volunteer" &&
          actor.organizer.assignedEventIds?.length
        ) {
          return refuse(403, "You can only edit the events you are assigned to.");
        }
      }
      const ownerId = existing?.ownerId || getWorkspaceOwnerId(actor.organizer);
      if (event.isPaid) {
        const fee = Number(paysOnline(event) ? event.feeReceives : event.ticketPrice);
        if (!(fee >= 1 && fee <= MAX_FEE_RUPEES)) {
          return refuse(400, `The entry fee must be between ₹1 and ₹${MAX_FEE_RUPEES.toLocaleString("en-IN")}.`);
        }
        // An event that already charges can still be edited after its payee was removed.
        const isNewMethod = !existing?.isPaid || paysOnline(existing) !== paysOnline(event);
        const payee = state.payeeDetails.find((p) => p.ownerId === ownerId);
        if (isNewMethod && paysOnline(event) && !payee?.account) {
          return refuse(409, "Connect Razorpay under Payments before you take cards.");
        }
        if (isNewMethod && !paysOnline(event) && !payee?.activeUpi) {
          return refuse(409, "Add a UPI ID under Payments before you charge an entry fee.");
        }
      }
      upsertServerEvent({ ...withServerFee(cleanEvent(event, existing), ownerId), ownerId });
      return ok();
    }
    case "deleteEvent": {
      if (body.eventId && state.deletedEventIds.includes(body.eventId)) return ok();
      const denied = staff(body.eventId);
      if (denied) return denied;
      deleteServerEvent(body.eventId as string);
      return ok();
    }
    case "registerTeam":
      return registerTeam(body, actor);
    case "checkInTeam":
    case "setCheckIn":
    case "toggleCheckIn": {
      const team = findTeam(body.teamId);
      if (!team) return refuse(404, "This squad no longer exists.");
      const denied = staff(team.eventId);
      if (denied) return denied;
      const isLeaving =
        action === "checkInTeam"
          ? body.presentMemberIds?.length === 0
          : action === "toggleCheckIn"
          ? team.checkedIn
          : !body.checkedIn;
      if (!mayEnter(team) && !isLeaving) return refuse(409, notPaid(team));
      if (action === "checkInTeam") {
        checkInServerTeamMembers(team.id, body.presentMemberIds);
      } else {
        // toggleCheckIn only comes from changes queued by an older app version.
        const present = action === "toggleCheckIn" ? !team.checkedIn : Boolean(body.checkedIn);
        checkInServerTeamMembers(team.id, present ? undefined : []);
      }
      return ok();
    }
    case "setMemberPresence":
    case "toggleMemberPresence": {
      const team = findTeam(body.teamId);
      if (!team || !body.memberId) return refuse(404, "This squad member no longer exists.");
      const denied = staff(team.eventId);
      if (denied) return denied;
      const present =
        action === "toggleMemberPresence"
          ? !isServerMemberPresent(team, body.memberId)
          : Boolean(body.present);
      if (present && !mayEnter(team)) return refuse(409, notPaid(team));
      setServerMemberPresence(team.id, body.memberId, present);
      return ok();
    }
    case "setPaymentStatus": {
      const team = findTeam(body.teamId);
      if (!team) return refuse(404, "This squad no longer exists.");
      const denied = staff(team.eventId);
      if (denied) return denied;
      if (team.paymentStatus === "free") return refuse(400, "This squad has no fee to confirm.");
      if (!isPaymentDecision(body.paymentStatus)) {
        return refuse(400, "Invalid payment status.");
      }
      if (body.paymentStatus === "verified" && !isAdmitted(team)) return refuse(409, notPaid(team));
      if (team.paymentStatus === body.paymentStatus) return ok();
      setServerPaymentStatus(team.id, body.paymentStatus, actor.organizer?.name || "");
      notePayment({
        teamId: team.id,
        eventId: team.eventId,
        what: body.paymentStatus === "verified" ? "Confirmed by hand" : body.paymentStatus === "not_received" ? "Marked as not received" : "Set back to waiting",
        by: actor.organizer?.name || "",
      });
      if (body.paymentStatus === "verified") emailTeam(team, "paid", "payment confirmed", `The organiser confirmed your payment. Your pass number is ${team.ticketId}.`);
      if (body.paymentStatus === "not_received") emailTeam(team, "payment_problem", "a problem with your payment", "The organiser could not find your payment. Open your pass and send the payment number again.");
      return ok();
    }
    case "submitMilestone":
      return submitMilestone(body, actor);
    case "upsertRubric": {
      const rubric = body.rubric;
      if (!validId(rubric?.id) || !rubric?.eventId || !rubric?.name) {
        return refuse(400, "Invalid rubric payload.");
      }
      const existing = state.rubrics.find((r) => r.id === rubric.id);
      const denied = staff(existing?.eventId || rubric.eventId);
      if (denied) return denied;
      if (!existing && wasDeleted(state, "rubrics", rubric.id)) {
        return refuse(410, "This rubric was deleted on another device.");
      }
      const within = (value: unknown, least: number, most: number, usual: number) =>
        Number.isFinite(Number(value)) && value !== null ? Math.min(most, Math.max(least, Number(value))) : usual;
      const eventId = existing?.eventId || rubric.eventId;
      upsertServerRubric({
        id: rubric.id,
        eventId,
        name: text(rubric.name, 120),
        description: text(rubric.description, 500),
        weightPercentage: within(rubric.weightPercentage, 0, 100, 25),
        maxPoints: within(rubric.maxPoints, 1, 1000, 10),
      });
      recountScores(eventId);
      return ok();
    }
    case "deleteRubric": {
      const rubric = state.rubrics.find((r) => r.id === body.rubricId);
      if (!rubric) return ok();
      const denied = staff(rubric.eventId);
      if (denied) return denied;
      deleteServerRubric(rubric.id);
      recountScores(rubric.eventId);
      return ok();
    }
    case "submitJudgeScore":
      return submitJudgeScore(body, actor);
    case "finalizeLeaderboard": {
      if (typeof body.finalized !== "boolean") return refuse(400, "Missing finalized flag.");
      const denied = staff(body.eventId);
      if (denied) return denied;
      setServerLeaderboardFinalized(body.eventId as string, body.finalized, actor.organizer?.name);
      return ok();
    }
    case "syncCertificateIndex":
      return syncCertificates(body, actor);
    case "revokeCertificate": {
      const code = (body.certificateCode || "").trim().toUpperCase();
      const cert = state.certificateIndex.find((c) => c.certificateCode.toUpperCase() === code);
      if (!cert) return refuse(404, "This certificate is not registered.");
      const denied = staff(cert.eventId);
      if (denied) return denied;
      revokeServerCertificate(code, text(body.revocationReason, 300));
      return ok();
    }
    case "upsertCheckpoint": {
      const checkpoint = body.checkpoint;
      if (!validId(checkpoint?.id) || !checkpoint?.eventId || !checkpoint?.name) {
        return refuse(400, "Invalid checkpoint payload.");
      }
      const existing = state.checkpoints.find((c) => c.id === checkpoint.id);
      const denied = staff(existing?.eventId || checkpoint.eventId);
      if (denied) return denied;
      if (!existing && wasDeleted(state, "checkpoints", checkpoint.id, checkpoint.createdAt)) {
        return refuse(410, "This checkpoint was deleted on another device.");
      }
      upsertServerCheckpoint({
        ...checkpoint,
        eventId: existing?.eventId || checkpoint.eventId,
      });
      return ok();
    }
    case "deleteCheckpoint": {
      const checkpoint = state.checkpoints.find((c) => c.id === body.checkpointId);
      if (!checkpoint) return ok();
      const denied = staff(checkpoint.eventId);
      if (denied) return denied;
      deleteServerCheckpoint(checkpoint.id);
      return ok();
    }
    case "recordCheckpointScan":
    case "syncOfflineCheckpointScans":
      return recordScans(body, actor);
    case "upsertJudgeAssignment": {
      if (!Array.isArray(body.assignments)) return refuse(400, "Missing assignments.");
      const denied = staff(body.eventId);
      if (denied) return denied;
      const teamIds = new Set(
        state.teams.filter((t) => t.eventId === body.eventId).map((t) => t.id)
      );
      setServerJudgeAssignments(
        body.eventId as string,
        body.assignments
          .filter((a) => validId(a?.id) && teamIds.has(a.teamId))
          .map((a) => ({ ...a, eventId: body.eventId as string })),
        body.coiEnabled
      );
      return ok();
    }
    case "createMentorTicket":
    case "claimMentorTicket":
    case "resolveMentorTicket":
      return mentorTicket(body, actor);
    case "upsertMatchmakingProfile": {
      if (!actor.participant) return refuse(401, "Sign in as a student to publish a profile.");
      const profile = body.profile;
      if (!validId(profile?.id) || !text(profile?.name, 120)) {
        return refuse(400, "Invalid matchmaking profile.");
      }
      if (!state.events.some((e) => e.id === profile.eventId)) {
        return refuse(404, "This event no longer exists.");
      }
      const email = actor.participant.email;
      const own = state.matchmakingProfiles.find(
        (p) => p.eventId === profile.eventId && p.email.toLowerCase() === email.toLowerCase()
      );
      const clash = state.matchmakingProfiles.some((p) => p.id === profile.id && p !== own);
      upsertServerMatchmakingProfile({
        id: own?.id || (clash ? newId("mm") : profile.id),
        eventId: profile.eventId,
        participantId: actor.participant.id,
        name: text(profile.name, 120),
        email,
        college: text(profile.college, 160),
        skills: (profile.skills || []).slice(0, 12).map((s) => text(s, 60)),
        bio: longText(profile.bio, 600),
        lookingForTeam: Boolean(profile.lookingForTeam),
        updatedAt: new Date().toISOString(),
      });
      return ok();
    }
    case "createJoinRequest": {
      if (!actor.participant) return refuse(401, "Sign in as a student to join a squad.");
      const request = body.joinRequest;
      const team = findTeam(request?.teamId);
      if (!validId(request?.id) || !team) return refuse(404, "This squad no longer exists.");
      if (state.teamJoinRequests.some((r) => r.id === request.id)) return ok();
      if (participantOwnsTeam(team, actor.participant)) {
        return refuse(400, "You are already in this squad.");
      }
      createServerJoinRequest({
        id: request.id,
        eventId: team.eventId,
        teamId: team.id,
        teamName: team.teamName,
        applicantName: text(request.applicantName, 120) || actor.participant.name,
        applicantEmail: actor.participant.email,
        applicantCollege: text(request.applicantCollege, 160) || actor.participant.college,
        skills: (request.skills || []).slice(0, 12).map((s) => text(s, 60)),
        note: longText(request.note, 600),
        status: "PENDING",
        createdAt: new Date().toISOString(),
      });
      return ok();
    }
    case "respondJoinRequest": {
      const request = state.teamJoinRequests.find((r) => r.id === body.requestId);
      const team = findTeam(request?.teamId);
      if (!request || !team) return refuse(404, "This request no longer exists.");
      if (body.requestStatus !== "ACCEPTED" && body.requestStatus !== "DECLINED") {
        return refuse(400, "Invalid answer.");
      }
      if (!isSquadMember(actor, team, body.ticketId)) {
        const denied = staff(team.eventId);
        if (denied) return denied;
      }
      if (request.status === body.requestStatus) return ok();
      if (request.status !== "PENDING") return refuse(409, "This request was already answered.");
      const result = respondServerJoinRequest(request.id, body.requestStatus);
      if (!result.ok) return refuse(409, result.error || "Could not answer this request.");
      if (body.requestStatus === "DECLINED") return ok();
      const event = state.events.find((e) => e.id === team.eventId);
      return {
        ...ok(),
        recheck: () => {
          const saved = findTeam(team.id);
          if (!saved || !event || saved.members.length <= Math.max(1, event.teamSizeMax || 4)) {
            return null;
          }
          registerServerTeam({
            ...saved,
            members: saved.members.filter((m) => m.id !== `m-join-${request.id}`),
          });
          createServerJoinRequest({ ...request, status: "PENDING" });
          return refuse(409, "This squad just filled up.");
        },
      };
    }
    case "upsertSponsorBounty": {
      const bounty = body.bounty;
      if (!validId(bounty?.id) || !bounty?.eventId || !bounty?.bountyTitle) {
        return refuse(400, "Invalid sponsor bounty payload.");
      }
      const existing = state.sponsorBounties.find((b) => b.id === bounty.id);
      const denied = staff(existing?.eventId || bounty.eventId);
      if (denied) return denied;
      if (!existing && wasDeleted(state, "sponsorBounties", bounty.id, bounty.createdAt)) {
        return refuse(410, "This bounty was deleted on another device.");
      }
      upsertServerSponsorBounty({ ...bounty, eventId: existing?.eventId || bounty.eventId });
      return ok();
    }
    case "deleteSponsorBounty": {
      const bounty = state.sponsorBounties.find((b) => b.id === body.bountyId);
      if (!bounty) return ok();
      const denied = staff(bounty.eventId);
      if (denied) return denied;
      deleteServerSponsorBounty(bounty.id);
      return ok();
    }
    case "broadcastEventAlert": {
      const alert = cleanEventAlert(body.alert, actor);
      if (!alert) return refuse(400, "Invalid event alert payload.");
      const denied = staff(alert.eventId);
      if (denied) return denied;
      addServerEventAlert(alert);
      return ok({ alert });
    }
    case "syncWorkspace": {
      const organizer = actor.organizer;
      if (!organizer) return refuse(401, "Please sign in as an organizer to do this.");
      const role = canVolunteerPerformWorkspaceAction(organizer, action);
      if (!role.allowed) return refuse(403, role.error || "Forbidden.");
      const ws = body.workspace || {};
      const may = (...list: Parameters<typeof hasPermission>[1][]) =>
        list.some((p) => hasPermission(organizer, p));
      const manages = may("manage_events");
      mergeClientWorkspace(
        {
          ...(manages
            ? { events: ws.events, checkpoints: ws.checkpoints }
            : {}),
          ...(may("on_spot_register", "manage_events") ? { teams: ws.teams } : {}),
          ...(may("gate_scanner", "name_list", "manage_events")
            ? { checkpointScans: ws.checkpointScans }
            : {}),
          ...(may("submissions", "manage_events") ? { submissions: ws.submissions } : {}),
          // Judges may only send their own scores, one at a time, with the checks above.
          ...(manages
            ? {
                rubrics: ws.rubrics,
                judgeScores: ws.judgeScores,
                judgeAssignments: ws.judgeAssignments,
                coiEnabledByEvent: ws.coiEnabledByEvent,
              }
            : {}),
          ...(may("leaderboard", "manage_events")
            ? { finalizedLeaderboards: ws.finalizedLeaderboards }
            : {}),
          ...(may("mentor_queue", "manage_events") ? { mentorTickets: ws.mentorTickets } : {}),
          ...(may("sponsor_portal", "manage_events")
            ? { sponsorBounties: ws.sponsorBounties, eventAlerts: ws.eventAlerts }
            : {}),
        },
        getWorkspaceOwnerId(organizer) as string,
        organizer.accountRole === "volunteer" ? organizer.assignedEventIds : undefined,
        organizer.accountRole === "volunteer"
      );
      return ok();
    }
    default:
      return performEventAction(body, actor, staff) || refuse(400, "Unsupported workspace action.");
  }
}

const ALERT_CATEGORIES = ["phase_deadline", "judging_callout", "meal_announcement", "general"];
const ALERT_CHANNELS = ["in_app", "email", "webhook", "whatsapp"];

export function cleanEventAlert(
  raw: EventAlert | undefined,
  actor: WorkspaceActor
): EventAlert | null {
  if (!validId(raw?.id) || !raw?.eventId || !raw?.title || !raw?.message) return null;
  return {
    id: raw.id,
    eventId: text(raw.eventId, 160),
    title: text(raw.title, 160),
    message: text(raw.message, 1200),
    category: ALERT_CATEGORIES.includes(raw.category) ? raw.category : "general",
    channel: ALERT_CHANNELS.includes(raw.channel) ? raw.channel : "in_app",
    createdAt: new Date().toISOString(),
    createdBy: actor.organizer?.name || text(raw.createdBy, 120) || "Organizer Desk",
  };
}
