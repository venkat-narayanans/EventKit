import type { GatewayId } from "@/lib/gateways/info";

export type EventCategory =
  | "hackathon"
  | "symposium"
  | "paper_presentation"
  | "robotics"
  | "coding_contest"
  | "project_expo"
  | "workshop";

export type EventStatus = "draft" | "registration_open" | "in_progress" | "judging" | "completed";

export type StationRole = "all" | "scanner" | "judging" | "certificates" | "events";

export type VolunteerPermission =
  | "gate_scanner"
  | "on_spot_register"
  | "name_list"
  | "manage_events"
  | "submissions"
  | "judging"
  | "leaderboard"
  | "certificates"
  | "naac_dossier"
  | "mentor_queue"
  | "sponsor_portal";

export type VolunteerRoleId =
  | "registration_desk"
  | "gate_only"
  | "submissions_desk"
  | "judging_panel"
  | "certificate_desk"
  | "mentor_desk"
  | "sponsor_desk"
  | "custom";

export interface EventPhase {
  id: string;
  order: number;
  title: string;
  instructions: string;
  deliverablesLabel?: string;
  deadline?: string;
  requireGithub?: boolean;
  requireDemo?: boolean;
  requireDeck?: boolean;
}

/** One entry of an account's own history, shown only to the person who owns it. */
export interface AccountChange {
  at: string;
  what: "name" | "organisation" | "password" | "devices" | "payments";
  from?: string;
  to?: string;
}

/** Kept on the server. Never part of what other people or other screens receive. */
export interface AccountSecurity {
  /** Sign-ins older than this moment (in milliseconds) no longer work. */
  sessionsValidFrom?: number;
  /** The owner has proved with Google or an email code that the address is theirs. */
  emailProven?: boolean;
  changes?: AccountChange[];
}

export interface ParticipantAccount extends AccountSecurity {
  id: string;
  email: string;
  password: string;
  name: string;
  college: string;
  authProvider?: "email" | "google";
  passwordConfigured?: boolean;
  createdAt: string;
}

export interface OrganizerAccount extends AccountSecurity {
  id: string;
  email: string;
  password: string;
  name: string;
  institution: string;
  plan: "single" | "pro" | "enterprise";
  subscriptionStatus: "pending_payment" | "verified";
  paymentOrderId?: string;
  paymentId?: string;
  paidAt?: string;
  authProvider?: "email" | "google";
  passwordConfigured?: boolean;
  createdAt: string;
  accountRole?: "owner" | "volunteer";
  parentOrganizerId?: string;
  volunteerRole?: VolunteerRoleId;
  assignedPermissions?: VolunteerPermission[];
  assignedEventIds?: string[];
  assignedCheckpointIds?: string[];
  active?: boolean;
}

/** The college or club behind an event, as students see it. The id is safe to publish. */
export interface PortalOrg {
  id: string;
  name: string;
}

export interface Event {
  id: string;
  ownerId?: string;
  /** Set by the server: which organisation's portal this event belongs to. */
  orgId?: string;
  festId: string;
  title: string;
  category: EventCategory;
  tagline: string;
  description: string;
  bannerUrl?: string;
  accentColor: string; // e.g. #3b82f6
  venue: string;
  startDate: string;
  endDate: string;
  registrationDeadline: string;
  teamSizeMin: number;
  teamSizeMax: number;
  maxTeams: number;
  currentTeamsCount: number;
  isPaid: boolean;
  /** What a squad pays. With online payment the server works it out from feeReceives. */
  ticketPrice: number;
  /** The owner's active UPI ID, set by the server. */
  upiId?: string;
  /** "upi": the squad sends the money itself and types the reference. Missing means "upi". */
  feeMethod?: "upi" | "online";
  /** What the college gets per squad after the gateway's charge, in rupees. */
  feeReceives?: number;
  prizes: {
    first: string;
    second: string;
    third: string;
    pool: string;
  };
  rules: string[];
  phases?: EventPhase[];
  /** Organizer's Date.getTimezoneOffset(), so servers read event times correctly. */
  timezoneOffsetMinutes?: number;
  updatedAt?: string;
}

/** Where one organizer's entry fees go. Every change needs proof that it is them. */
export interface PayeeDetails {
  ownerId: string;
  /** Squads pay these from a UPI app. Only the active one is shown to them. */
  upiIds: PayeeUpi[];
  activeUpi?: string;
  /** The bank account that gets this organizer's share of card and online UPI payments. */
  bank?: PayeeBank;
}

export interface PayeeUpi {
  upiId: string;
  /** The name a UPI app shows for this ID, so students can check it. */
  name: string;
  addedAt: string;
}

/** The full account number is only at the gateway. Festra keeps what the owner needs to recognise it. */
export interface PayeeBank {
  /** The gateway's own id for this bank account. */
  payeeId: string;
  gateway: GatewayId;
  mode: "test" | "live";
  holder: string;
  lastDigits: string;
  status: "active" | "checking" | "problem";
  addedAt: string;
}

/** One gateway order for one squad's fee. */
export interface FeeOrder {
  id: string;
  gateway: GatewayId;
  /** Opens the gateway's payment window for this order. */
  session: string;
  ownerId: string;
  eventId: string;
  teamId: string;
  teamName: string;
  payeeId: string;
  mode: "test" | "live";
  amountPaise: number;
  /** The college's part. The gateway sends it to them, never through Festra. */
  collegePaise: number;
  status: "created" | "paid";
  createdAt: string;
  paymentId?: string;
  method?: string;
  paidAt?: string;
  /** The squad had already paid, or no longer exists, so this money should go back. */
  extra?: boolean;
}

export interface TeamMember {
  id: string;
  name: string;
  email: string;
  college: string;
  role: "lead" | "member";
  present?: boolean;
  checkedInAt?: string;
}

export interface PaymentCheck {
  result: "not_found" | "amount" | "taken" | "too_old" | "returned";
  at: string;
  receivedPaise?: number;
}

/** A payment counts for one squad only, also after its event is deleted. */
export interface UsedReference {
  ownerId: string;
  reference: string;
  teamId: string;
  at: string;
}

export interface RegisteredTeam {
  id: string;
  eventId: string;
  participantId?: string;
  registrationSource?: "portal" | "on_spot";
  teamName: string;
  leaderEmail: string;
  leaderName: string;
  collegeName: string;
  members: TeamMember[];
  ticketId: string;
  paymentStatus: "free" | "verified" | "pending";
  utrNumber?: string;
  /** Set by the server when the payment gateway confirmed the payment. */
  paidOnline?: boolean;
  /** When this squad last opened the payment. Keeps its place while it pays. */
  payingSince?: string;
  /** The UPI ID this squad was shown when it paid. */
  paidTo?: string;
  /** When the organiser could not find the payment. The squad then sends its reference again. */
  paymentRejectedAt?: string;
  /** The fee in rupees that this squad was shown when it paid. */
  feeDue?: number;
  referenceSentAt?: string;
  /** Why the organiser's statement did not confirm this squad. */
  paymentCheck?: PaymentCheck;
  /** Who confirmed the payment, so the organiser can look back. */
  paymentConfirmed?: { by: "statement" | "person"; name: string; at: string };
  registeredAt: string;
  checkedIn: boolean;
  checkedInAt?: string;
}

export interface MilestoneSubmission {
  id: string;
  teamId: string;
  teamName: string;
  participantId?: string;
  eventId: string;
  phase: number;
  phaseId?: string;
  phaseTitle?: string;
  problemStatement: string;
  submissionNotes?: string;
  techStack: string[];
  githubRepoUrl: string;
  liveDemoUrl?: string;
  presentationDeckUrl?: string;
  commitsCount: number;
  submittedAt: string;
}

export interface RubricDimension {
  id: string;
  eventId: string;
  name: string;
  description: string;
  weightPercentage: number;
  maxPoints: number;
}

export interface JudgeScore {
  id: string;
  eventId: string;
  teamId: string;
  teamName: string;
  judgeName: string;
  scores: Record<string, number>; // rubricId -> score
  totalRaw: number;
  normalizedScore?: number;
  feedback?: string;
  evaluatedAt: string;
}

/** One team's place in an event's results. */
export interface StandingRow {
  teamId: string;
  teamName: string;
  projectTitle: string;
  memberCount: number;
  collegeName: string;
  judgeCount: number;
  avgRaw: number;
  normalized: number;
  feedback: string;
  rank: number;
}

export interface JudgeEvaluation {
  id: string;
  judgeId: string;
  judgeName: string;
  judgeTitle?: string;
  teamId: string;
  teamName: string;
  scores: Record<string, number>;
  totalWeightedScore: number;
  normalizedZScore?: number;
  privateNotes?: string;
  publicFeedback?: string;
  evaluatedAt: string;
}

export type CanvasElementType =
  | "name"
  | "event"
  | "institution"
  | "role"
  | "date"
  | "qr"
  | "signatures"
  | "custom_text"
  | "logo"
  | "signature_img"
  | "seal"
  | "divider"
  | "box";

export type CanvasElementKind = "text" | "image" | "shape" | "badge" | "qr";

export type CertificateBorderStyle =
  | "none"
  | "classic_double"
  | "modern_accent"
  | "ornate_corners"
  | "minimal_line"
  | "ribbon_sidebar"
  | "geometric_corners";

export type CertificateBadgeStyle =
  | "gold_seal"
  | "blue_crest"
  | "star_ribbon"
  | "verified_stamp";

export interface CanvasElement {
  id: string;
  kind?: CanvasElementKind; // defaults to "text" (or inferred from type)
  type: CanvasElementType;
  label: string;
  text: string;
  xPercent: number; // 0 to 100 on canvas
  yPercent: number; // 0 to 100 on canvas
  fontSize: number; // px in virtual 1200x850 canvas coordinate space
  fontFamily: string;
  color: string;
  fontWeight: string;
  fontStyle?: "normal" | "italic";
  textTransform?: "none" | "uppercase" | "capitalize";
  letterSpacing?: number; // px
  textAlign?: "left" | "center" | "right";
  backgroundPillColor?: string; // optional Canva-style badge pill behind text
  textShadow?: boolean; // subtle drop shadow for depth on dark/photo canvases
  opacity?: number; // 0 to 1
  rotation?: number; // degrees
  enabled: boolean;
  locked?: boolean;
  // Image / Logo / Signature / Shape / Badge properties
  imageDataUrl?: string;
  widthPercent?: number; // % of canvas width (1..100)
  heightPercent?: number; // % of canvas height (0.2..100)
  borderRadius?: number; // px (999 for circular)
  badgeStyle?: CertificateBadgeStyle;
  shapeType?: "line" | "rectangle" | "pill";
}

export interface CertificateConfig {
  eventId: string;
  templateId?: string;
  backgroundDataUrl: string; // Base64 or URL
  backgroundColor?: string;
  backgroundGradient?: string;
  borderStyle?: CertificateBorderStyle;
  borderColor?: string;
  accentColor?: string;
  elements: CanvasElement[];
  width: number;
  height: number;
}

export type CertificateBatchType = "participation" | "winner";

export interface CertificateRecipient {
  id: string;
  name: string;
  email: string;
  teamName: string;
  collegeName: string;
  awardRole: string;
  projectTitle?: string;
  leaderboardPlace?: string; // e.g. "1st Place — Grand Prize Winner"
  leaderboardRank?: number; // 1, 2, 3
  certificateType?: CertificateBatchType;
  certificateCode: string;
  verificationHash: string;
  issueDate: string;
  source: "registration" | "imported" | "leaderboard";
}

export interface GeneratedCertificate {
  id: string;
  eventId: string;
  eventTitle: string;
  batchType: CertificateBatchType;
  recipient: CertificateRecipient;
  generatedAt: string;
  emailSentAt?: string;
  revokedAt?: string;
  revocationReason?: string;
  templateVersionId?: string;
  templateSnapshot: CertificateConfig;
}

/**
 * Ultra-lightweight cloud verification index (~250 bytes per certificate).
 * Heavy canvas backgrounds, logos, signatures, and rendered PNGs stay strictly
 * in the organizer's browser IndexedDB to keep cloud database costs minimal.
 */
export interface CertificateVerificationRecord {
  id: string;
  eventId: string;
  eventTitle: string;
  batchType: CertificateBatchType;
  recipientName: string;
  teamName: string;
  collegeName: string;
  awardRole: string;
  projectTitle?: string;
  leaderboardPlace?: string;
  certificateCode: string;
  verificationHash: string;
  issueDate: string;
  revokedAt?: string;
  revocationReason?: string;
}

// =========================================================================
// PRIORITY 1: MULTI-CHECKPOINT QR SCANNING & OFFLINE QUEUE
// =========================================================================

export type CheckpointType =
  | "entry"
  | "meal"
  | "swag"
  | "mentor"
  | "hardware"
  | "custom";

export interface EventCheckpoint {
  id: string;
  eventId: string;
  name: string;
  type: CheckpointType;
  maxScansPerAttendee: number; // default 1 for Claimed-Once checks (Lunch, Swag, Main Entry)
  isActive: boolean;
  createdAt: string;
}

export interface CheckpointScan {
  id: string;
  checkpointId: string;
  eventId: string;
  teamId: string;
  attendeeId: string; // ticketId or member.id
  attendeeName?: string;
  teamName: string;
  scannedByUserId?: string;
  scannedAt: string;
  clientScanId: string; // UUID for idempotent offline deduplication
  syncedAt?: string;
}

export interface QueuedOfflineScan {
  clientScanId: string;
  checkpointId: string;
  eventId: string;
  rawPayload: string;
  teamId: string;
  teamName: string;
  ticketId: string;
  scannedByUserId?: string;
  scannedAt: string;
}

// =========================================================================
// PRIORITY 2: JUDGE ASSIGNMENTS & CONFLICT OF INTEREST
// =========================================================================

export interface JudgeAssignment {
  id: string;
  eventId: string;
  judgeId: string; // userId or lowercase normalized name/email
  judgeName: string;
  judgeEmail?: string;
  judgeInstitution?: string;
  teamId: string;
  isConflictBlocked: boolean;
  conflictReason?: string;
  assignedAt: string;
}

// =========================================================================
// PRIORITY 6: MENTOR QUEUE & HELPDESK SYSTEM
// =========================================================================

export type MentorTicketStatus = "OPEN" | "CLAIMED" | "RESOLVED";

export interface MentorTicket {
  id: string;
  eventId: string;
  teamId: string;
  teamName: string;
  tableLocation: string;
  topicTag: string; // e.g. Backend, AI/ML, UI/UX, Pitch, Hardware
  description: string;
  status: MentorTicketStatus;
  claimedByMentorId?: string;
  claimedByMentorName?: string;
  createdAt: string;
  claimedAt?: string;
  resolvedAt?: string;
}

// =========================================================================
// PRIORITY 7: TEAM FORMATION & MATCHMAKING BOARD
// =========================================================================

export interface MatchmakingProfile {
  id: string;
  eventId: string;
  participantId?: string;
  name: string;
  email: string;
  college: string;
  skills: string[];
  bio: string;
  lookingForTeam: boolean;
  updatedAt: string;
}

/** A squad with free places, as shown to other students. No contact details. */
export interface OpenTeamSummary {
  id: string;
  eventId: string;
  teamName: string;
  collegeName: string;
  memberCount: number;
}

export type JoinRequestStatus = "PENDING" | "ACCEPTED" | "DECLINED";

export interface TeamJoinRequest {
  id: string;
  eventId: string;
  teamId: string;
  teamName: string;
  applicantName: string;
  applicantEmail: string;
  applicantCollege: string;
  skills: string[];
  note: string;
  status: JoinRequestStatus;
  createdAt: string;
}

// =========================================================================
// PRIORITY 8: SPONSOR PORTAL & AUTOMATED ALERTS
// =========================================================================

export interface SponsorBounty {
  id: string;
  eventId: string;
  sponsorName: string;
  bountyTitle: string;
  problemStatement: string;
  prizeAmount: string;
  contactEmail?: string;
  logoText?: string;
  createdAt: string;
}

export type AlertChannel = "in_app" | "email" | "webhook" | "whatsapp";

export interface EventAlert {
  id: string;
  eventId: string;
  title: string;
  message: string;
  category: "phase_deadline" | "judging_callout" | "meal_announcement" | "general";
  channel: AlertChannel;
  createdBy: string;
  createdAt: string;
}

export interface PushSubscriptionRecord {
  id: string;
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
  /** Alerts for every event of this organisation. */
  orgId?: string;
  /** Alerts for these events only. */
  eventIds?: string[];
  /** Saved by older versions of the app. */
  eventId?: string;
  createdAt: string;
}
