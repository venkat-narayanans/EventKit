import {
  CanvasElement,
  CanvasElementKind,
  CertificateBadgeStyle,
  CertificateBatchType,
  CertificateConfig,
  CertificateBorderStyle,
  CertificateRecipient,
  Event,
  GeneratedCertificate,
  JudgeScore,
  MilestoneSubmission,
  RegisteredTeam,
  StandingRow,
} from "@/types";
import { certificateCodeFor } from "./ids";
import { SITE_URL } from "./seo";
import { isValidEmail } from "./security";
import { mayEnter } from "./teamFee";
import { buildCertificateVerifyUrl, buildQrSvgPaths } from "./qr";

export const CERT_CANVAS_WIDTH = 1200;
export const CERT_CANVAS_HEIGHT = 850;

/**
 * Simple cryptographic-style hash generator for tamper-proof verification strings.
 * Combines recipient metadata with a salt to create verifiable certificate signatures.
 */
export function generateVerificationHash(
  certificateCode: string,
  recipientRoll: string,
  eventId: string,
  role: string
): string {
  const secretSalt = "FESTRA_TAMPER_PROOF_SECURE_VAULT_KEY_2026";
  const data = `${certificateCode}:${recipientRoll.toUpperCase()}:${eventId}:${role}:${secretSalt}`;

  let h1 = 0xdeadbeef,
    h2 = 0x41c6ce57,
    h3 = 0x85ebca6b,
    h4 = 0xc2b2ae35;

  for (let i = 0; i < data.length; i++) {
    const ch = data.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
    h3 = Math.imul(h3 ^ ch, 2246822507);
    h4 = Math.imul(h4 ^ ch, 3266489909);
  }

  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h3 ^ (h3 >>> 13), 3266489909);
  h3 = Math.imul(h3 ^ (h3 >>> 16), 2246822507) ^ Math.imul(h4 ^ (h4 >>> 13), 3266489909);
  h4 = Math.imul(h4 ^ (h4 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);

  const hex1 = (h1 >>> 0).toString(16).padStart(8, "0");
  const hex2 = (h2 >>> 0).toString(16).padStart(8, "0");
  const hex3 = (h3 >>> 0).toString(16).padStart(8, "0");
  const hex4 = (h4 >>> 0).toString(16).padStart(8, "0");

  return `0x${hex1}${hex2}${hex3}${hex4}`.toLowerCase();
}

/**
 * Calculates optimal font size in pixels to prevent long names from breaking certificate canvas bounds.
 */
export function calculateAutoFontSize(
  text: string,
  containerWidthPx: number,
  baseFontSizePx: number = 48,
  minFontSizePx: number = 22
): number {
  if (!text || text.length === 0) return baseFontSizePx;

  const estimatedCharWidthRatio = 0.55;
  const estimatedTextWidth = text.length * baseFontSizePx * estimatedCharWidthRatio;

  if (estimatedTextWidth <= containerWidthPx) {
    return baseFontSizePx;
  }

  const scaledSize = Math.floor(containerWidthPx / (text.length * estimatedCharWidthRatio));
  return Math.max(minFontSizePx, Math.min(baseFontSizePx, scaledSize));
}

/**
 * Generates an official LinkedIn Add-to-Profile URL.
 */
export function generateLinkedInCertificateUrl(cert: {
  certificateCode: string;
  eventName: string;
  institutionName: string;
  issueDate: string; // YYYY-MM-DD
  verificationUrl: string;
}): string {
  // The date is written out, such as "December 27, 2026".
  const issued = new Date(cert.issueDate);
  const date = Number.isNaN(issued.getTime()) ? new Date() : issued;

  const params = new URLSearchParams({
    startTask: "CERTIFICATION_NAME",
    name: `${cert.eventName} — Proof of Work & Achievement`,
    organizationName: cert.institutionName,
    issueYear: String(date.getFullYear()),
    issueMonth: String(date.getMonth() + 1),
    certUrl: cert.verificationUrl,
    certId: cert.certificateCode,
  });

  return `https://www.linkedin.com/profile/add?${params.toString()}`;
}

/**
 * Infer element kind cleanly for both legacy and new elements.
 */
export function getElementKind(el: CanvasElement): CanvasElementKind {
  if (el.kind) return el.kind;
  if (el.type === "logo" || el.type === "signature_img") return "image";
  if (el.type === "seal") return "badge";
  if (el.type === "divider" || el.type === "box") return "shape";
  if (el.type === "qr") return "qr";
  return "text";
}

/** Colleges, people and claims that older versions of the designs were filled in with. None of them is real. */
const MADE_UP_HOSTS = new Set([
  "NATIONAL INSTITUTE OF TECHNOLOGY • DEPT. OF CSE",
  "NATIONAL INSTITUTE OF TECHNOLOGY • OFFICIAL ACADEMIC CREDENTIAL",
  "NATIONAL INSTITUTE OF TECHNOLOGY • OFFICIAL TRANSCRIPT",
  "NATIONAL RESEARCH SYMPOSIUM • ACADEMIC EXCELLENCE BOARD",
  "FEZTRA HACKATHON CREDENTIAL • VERIFIED PROOF OF WORK",
  "SENATE OF ACADEMIC EXCELLENCE • CHENNAI",
  "GLOBAL INNOVATION & TECH SUMMIT",
  "DESIGNATHON CREATIVE LAB • COHORT 2026",
  "FEZTRA PRESTIGE LAUREATE • OFFICIAL AWARD",
]);
const MADE_UP_TEXTS: Record<string, string> = {
  "Dr. K. Ramanathan (HOD)  •  Dr. S. Meenakshi (Dean)": "Head of Department  •  Dean",
  "Dr. K. Ramanathan • Convener": "Convener",
  "Dr. K. Ramanathan (Chair)  •  Dr. S. Meenakshi (Dean)": "Chair  •  Dean",
  "Dr. K. Ramanathan (HOD)  •  Dr. S. Meenakshi (Convener)": "Head of Department  •  Convener",
  "Prof. R. Subramanian (Dean)  •  Dr. K. Ramanathan (HOD)": "Dean  •  Head of Department",
  "Recorded on the immutable Feztra credential registry with SHA-256 verification.": "In recognition of dedication, creativity & active contribution during the event.",
};

/** Takes the made-up college and names out of a design that was saved before they were removed. */
export function withoutMadeUpDetails(config: CertificateConfig): CertificateConfig {
  return {
    ...config,
    elements: config.elements.map((el) => {
      const text = MADE_UP_HOSTS.has(el.text) ? "{{host_college}}" : MADE_UP_TEXTS[el.text] ?? el.text;
      return text === el.text ? el : { ...el, text };
    }),
  };
}

/** Puts the organiser's own college into a design. Without a college, that line is left out. */
export function withHostCollege(config: CertificateConfig, hostCollege?: string): CertificateConfig {
  const host = hostCollege?.trim() || "";
  return {
    ...config,
    elements: withoutMadeUpDetails(config).elements.map((el) => {
      if (!HOST_TOKEN.test(el.text)) return el;
      const text = el.text.replace(new RegExp(HOST_TOKEN, "gi"), () => host).trim();
      return { ...el, text, enabled: el.enabled && text !== "" };
    }),
  };
}

const HOST_TOKEN = /\{\{host_college\}\}/i;

/** White ink on dark paper, dark ink on light paper. */
export function isDarkColor(hex?: string): boolean {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(hex || "");
  if (!m) return false;
  const [r, g, b] = m.slice(1).map((x) => parseInt(x, 16));
  return 0.299 * r + 0.587 * g + 0.114 * b < 128;
}

/** The size at which a line stays inside the certificate and clear of the seals and logos beside it. */
export function fitFontSize(el: CanvasElement, text: string, config: Omit<CertificateConfig, "eventId">): number {
  const W = config.width || CERT_CANVAS_WIDTH;
  const H = config.height || CERT_CANVAS_HEIGHT;
  const x = (el.xPercent / 100) * W;
  const y = (el.yPercent / 100) * H;
  let left = 48;
  let right = W - 48;
  for (const other of config.elements) {
    const kind = getElementKind(other);
    if (!other.enabled || (kind !== "badge" && kind !== "image")) continue;
    const w = ((other.widthPercent || 10) / 100) * W;
    const h = ((other.heightPercent || 14) / 100) * H;
    const ox = (other.xPercent / 100) * W;
    // Large pictures are backgrounds, and a seal in the middle was put there on purpose.
    if (w > W / 4 || Math.abs(ox - x) < W / 5) continue;
    if (Math.abs((other.yPercent / 100) * H - y) > (h + el.fontSize) / 2) continue;
    if (ox > x) right = Math.min(right, ox - w / 2 - 14);
    else left = Math.max(left, ox + w / 2 + 14);
  }
  const room = Math.max(80, el.textAlign === "left" ? right - x : el.textAlign === "right" ? x - left : 2 * Math.min(x - left, right - x));
  if (el.type === "name") return calculateAutoFontSize(text, Math.min(W * 0.78, room), el.fontSize, 14);
  // Capitals are wider than small letters.
  const letter = text === text.toUpperCase() ? 0.68 : 0.55;
  const width = text.length * (el.fontSize * letter + (el.letterSpacing || 0));
  return width <= room ? el.fontSize : Math.max(8, Math.floor((el.fontSize * room) / width));
}

/** The seals, on a 120 by 120 sheet. The editor and every download draw them from here. */
export function badgeMarkup(style: CertificateBadgeStyle = "blue_crest", inkColor?: string): string {
  const ink = escapeXml(inkColor || "#2563eb");
  if (style === "gold_seal") {
    const id = `gold-${ink.replace(/[^a-zA-Z0-9]/g, "")}`;
    return `<defs><linearGradient id="${id}" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#fde68a"/><stop offset="50%" stop-color="${ink}"/><stop offset="100%" stop-color="#92400e"/></linearGradient></defs>
<path d="M40 84 L30 116 L48 106 L58 118 L58 86 Z" fill="${ink}" opacity="0.88"/>
<path d="M80 84 L90 116 L72 106 L62 118 L62 86 Z" fill="${ink}" opacity="0.95"/>
<circle cx="60" cy="52" r="40" fill="url(#${id})" stroke="#fef3c7" stroke-width="2.5"/>
<circle cx="60" cy="52" r="32" fill="none" stroke="#ffffff" stroke-width="1.5" stroke-dasharray="4 3"/>
<polygon points="60,26 66,42 83,42 69,52 74,68 60,58 46,68 51,52 37,42 54,42" fill="#ffffff" opacity="0.95"/>`;
  }
  if (style === "star_ribbon") {
    return `<circle cx="60" cy="60" r="48" fill="${ink}" fill-opacity="0.1" stroke="${ink}" stroke-width="3"/>
<circle cx="60" cy="60" r="38" fill="none" stroke="${ink}" stroke-width="1.5" stroke-dasharray="5 3"/>
<polygon points="60,24 68,45 90,45 72,58 79,80 60,67 41,80 48,58 30,45 52,45" fill="${ink}"/>`;
  }
  if (style === "verified_stamp") {
    return `<circle cx="60" cy="60" r="50" fill="${ink}" fill-opacity="0.12" stroke="${ink}" stroke-width="3.5"/>
<circle cx="60" cy="60" r="41" fill="none" stroke="${ink}" stroke-width="1.5" stroke-dasharray="3 3"/>
<path d="M40 52 L54 66 L82 36" fill="none" stroke="${ink}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>
<text x="60" y="86" text-anchor="middle" font-size="10" font-weight="800" letter-spacing="1" fill="${ink}" font-family="Inter, sans-serif">VERIFIED</text>`;
  }
  return `<path d="M60 10 L102 26 L102 62 C102 88 83 104 60 112 C37 104 18 88 18 62 L18 26 Z" fill="${ink}" fill-opacity="0.12" stroke="${ink}" stroke-width="4"/>
<path d="M60 22 L91 34 L91 60 C91 80 77 93 60 100 C43 93 29 80 29 60 L29 34 Z" fill="${ink}" fill-opacity="0.92"/>
<polygon points="60,38 65,51 79,51 68,59 72,72 60,64 48,72 52,59 41,51 55,51" fill="#ffffff"/>`;
}

/**
 * Resolves dynamic mail-merge variables for a given certificate element & recipient.
 * - For Participation certificates: Keeps ALL wording uniform across every participant;
 *   only the student's name ({{participant_name}} / type==="name") and verification ID change!
 * - For Winner certificates: Auto-fills leaderboard place, team name, project title, and member name.
 */
export function resolveElementText(
  el: CanvasElement,
  recipient: CertificateRecipient | null | undefined,
  eventTitle: string
): string {
  if (!recipient) return el.text;
  // A line about a project says nothing when no project was handed in.
  if (!recipient.projectTitle && /\{\{project_title\}\}/i.test(el.text)) return "";

  const hasTokens = /\{\{[a-z_]+\}\}/i.test(el.text);

  if (hasTokens) {
    return el.text
      .replace(/\{\{participant_name\}\}/gi, () => recipient.name)
      .replace(/\{\{team_name\}\}/gi, () => recipient.teamName)
      .replace(/\{\{college_name\}\}/gi, () => recipient.collegeName)
      .replace(/\{\{event_title\}\}/gi, () => eventTitle)
      .replace(/\{\{award_role\}\}/gi, () => recipient.awardRole)
      .replace(
        /\{\{leaderboard_place\}\}/gi,
        recipient.leaderboardPlace || recipient.awardRole
      )
      .replace(
        /\{\{leaderboard_rank\}\}/gi,
        recipient.leaderboardRank ? `#${recipient.leaderboardRank}` : ""
      )
      .replace(
        /\{\{project_title\}\}/gi,
        () => recipient.projectTitle || ""
      )
      .replace(/\{\{certificate_id\}\}/gi, recipient.certificateCode)
      .replace(/\{\{issue_date\}\}/gi, recipient.issueDate);
  }

  // Automatic smart binding so 1-click generation always changes the student name & QR code
  if (el.type === "name") {
    return recipient.name;
  }
  if (el.type === "qr") {
    return `VERIFY: ${recipient.certificateCode}`;
  }
  // Only override static role text for Winner batches; keep Participation wording 100% uniform!
  if (el.type === "role" && recipient.certificateType === "winner") {
    return `${recipient.leaderboardPlace || recipient.awardRole} — ${eventTitle}`;
  }

  return el.text;
}

/**
 * Extracts individual participants from registered teams + imported roster for uniform
 * PARTICIPATION certificates (every student gets the exact same participation content,
 * with ONLY their student name & unique verification code personalized).
 */
export function buildRecipientsFromEvent(
  teams: RegisteredTeam[],
  _judgeScores: JudgeScore[],
  event: Event | undefined,
  extraRecipients: CertificateRecipient[] = []
): CertificateRecipient[] {
  const eventId = event?.id || "default-event";
  const issueDate = new Date().toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
  });

  const uniformRole = "Certificate of Active Participation";
  const recipients: CertificateRecipient[] = [];
  const seenKeys = new Set<string>();

  // A squad that never paid did not take part.
  const eventTeams = teams.filter((t) => t.eventId === eventId && mayEnter(t));

  for (const team of eventTeams) {
    const members =
      team.members && team.members.length > 0
        ? team.members
        : [
            {
              id: `lead-${team.id}`,
              name: team.leaderName,
              email: team.leaderEmail,
              college: team.collegeName,
              role: "lead" as const,
            },
          ];

    for (const member of members) {
      const key = `${member.name.toLowerCase()}::${team.teamName.toLowerCase()}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);

      const code = certificateCodeFor("participation", eventId, `${team.id}|${member.id}`, event?.certificateSeed);
      recipients.push({
        id: `rec-reg-${team.id}-${member.id}`,
        name: member.name,
        email: member.email || team.leaderEmail,
        teamName: team.teamName,
        collegeName: member.college || team.collegeName,
        awardRole: uniformRole,
        certificateType: "participation",
        certificateCode: code,
        verificationHash: generateVerificationHash(
          code,
          member.email || member.name,
          eventId,
          uniformRole
        ),
        issueDate,
        source: "registration",
      });
    }
  }

  for (const extra of extraRecipients) {
    const key = `${extra.name.toLowerCase()}::${extra.teamName.toLowerCase()}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);

    const code = certificateCodeFor("participation", eventId, `extra|${key}`, event?.certificateSeed);
    recipients.push({
      ...extra,
      awardRole: uniformRole,
      certificateType: "participation",
      certificateCode: code,
      verificationHash: generateVerificationHash(
        code,
        extra.email || extra.name,
        eventId,
        uniformRole
      ),
      issueDate: extra.issueDate || issueDate,
    });
  }

  return recipients;
}

/**
 * Extracts Winner Certificate recipients directly from the Finalized Leaderboard standings,
 * pulling each winning team's Place (#1, #2, #3), Team Name, Project Title (from Submissions),
 * and every team member's Name & Registered Email ID!
 */
export function buildWinnerRecipientsFromLeaderboard(
  teams: RegisteredTeam[],
  standings: StandingRow[],
  submissions: MilestoneSubmission[],
  event: Event | undefined,
  topN: number = 3
): CertificateRecipient[] {
  const eventId = event?.id || "default-event";
  const issueDate = new Date().toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
  });

  // Squads that share a place all get their certificate, with that place on it.
  const rankedTeams = [...standings].sort((a, b) => a.rank - b.rank).filter((row) => row.rank <= topN);

  const placeLabels = [
    "1st Place — Grand Prize Winner",
    "2nd Place — First Runner-Up",
    "3rd Place — Second Runner-Up",
  ];

  const winners: CertificateRecipient[] = [];

  rankedTeams.forEach((ranked) => {
    const rank = ranked.rank;
    const placeLabel = placeLabels[rank - 1] || `#${rank} Place Finalist`;
    const team = teams.find((t) => t.id === ranked.teamId && t.eventId === eventId) ||
      teams.find((t) => t.eventId === eventId && t.teamName.toLowerCase() === ranked.teamName.toLowerCase());
    const submission = submissions.find(
      (s) =>
        s.eventId === eventId &&
        !s.isDraft &&
        (s.teamId === ranked.teamId ||
          s.teamName.toLowerCase() === ranked.teamName.toLowerCase())
    );

    const projectTitle = submission?.problemStatement;
    const collegeName =
      team?.collegeName || ranked.collegeName || "";

    const members =
      team?.members && team.members.length > 0
        ? team.members
        : [
            {
              id: `win-lead-${ranked.teamId}`,
              name: team?.leaderName || `${ranked.teamName} Lead`,
              email:
                team?.leaderEmail || "",
              college: collegeName,
              role: "lead" as const,
            },
          ];

    for (const member of members) {
      const code = certificateCodeFor("winner", eventId, `${ranked.teamId}|${member.id}`, event?.certificateSeed);
      winners.push({
        id: `rec-win-${ranked.teamId}-${member.id}`,
        name: member.name,
        email: member.email || team?.leaderEmail || "",
        teamName: team?.teamName || ranked.teamName,
        collegeName: member.college || collegeName,
        awardRole: placeLabel,
        leaderboardPlace: placeLabel,
        leaderboardRank: rank,
        projectTitle,
        certificateType: "winner",
        certificateCode: code,
        verificationHash: generateVerificationHash(
          code,
          member.email || member.name,
          eventId,
          placeLabel
        ),
        issueDate,
        source: "leaderboard",
      });
    }
  });

  return winners;
}

/**
 * Builds a dedicated Winner Certificate template starting from the organizer's current
 * sample design (preserving uploaded College Logos, Dean Signatures, Custom Background,
 * Borders, and Colors) while automatically binding Leaderboard Place, Team Name & Project Title!
 */
export function buildWinnerTemplateFromBase(
  baseConfig: CertificateConfig
): CertificateConfig {
  // Preserve custom uploaded assets (logos, signature images) & user's branding
  const preservedAssets = baseConfig.elements
    .filter((el) => {
      const k = getElementKind(el);
      return k === "image" || el.type === "institution" || el.type === "signatures" || el.type === "date";
    })
    // The winner title sits higher than the title of most designs, so a line in its way moves above it.
    .map((el) => ({
      ...el,
      ...(el.type === "institution" && el.yPercent > 16 && el.yPercent < 30 ? { yPercent: 16 } : {}),
    }));

  const isDark = !baseConfig.backgroundDataUrl && isDarkColor(baseConfig.backgroundColor);
  const primaryInk = isDark ? "#ffffff" : "#0f172a";
  const accentBlue = isDark ? "#38bdf8" : baseConfig.borderColor || "#2563eb";
  const goldAccent = "#d97706";
  const mutedInk = isDark ? "#94a3b8" : "#475569";

  const hasInstitution = preservedAssets.some((e) => e.type === "institution");
  const hasDate = preservedAssets.some((e) => e.type === "date");
  const hasSignatures = preservedAssets.some((e) => e.type === "signatures");

  const winnerElements: CanvasElement[] = [
    ...preservedAssets,
    {
      id: "win-gold-seal",
      kind: "badge",
      type: "seal",
      label: "Winner Gold Seal",
      text: "",
      xPercent: 90,
      yPercent: 13,
      fontSize: 16,
      fontFamily: "Georgia, serif",
      color: goldAccent,
      fontWeight: "700",
      widthPercent: 9,
      heightPercent: 12.5,
      badgeStyle: "gold_seal",
      opacity: 1,
      enabled: true,
    },
    ...(!hasInstitution
      ? [
          {
            id: "win-institution",
            kind: "text" as const,
            type: "institution" as const,
            label: "Host College / Institution",
            text: "{{host_college}}",
            xPercent: 50,
            yPercent: 14,
            fontSize: 16,
            fontFamily: "Inter, sans-serif",
            color: accentBlue,
            fontWeight: "700",
            letterSpacing: 2.5,
            textTransform: "uppercase" as const,
            enabled: true,
          },
        ]
      : []),
    {
      id: "win-title",
      kind: "text",
      type: "event",
      label: "Winner Title",
      text: "CERTIFICATE OF EXCELLENCE",
      xPercent: 50,
      yPercent: 24,
      fontSize: 52,
      fontFamily: "'Festra Certificate', 'Lilita One', sans-serif",
      color: primaryInk,
      fontWeight: "900",
      letterSpacing: 2,
      textTransform: "uppercase",
      enabled: true,
    },
    {
      id: "win-place",
      kind: "text",
      type: "role",
      label: "Leaderboard Place",
      text: "{{leaderboard_place}} — {{event_title}}",
      xPercent: 50,
      yPercent: 34,
      fontSize: 22,
      fontFamily: "Inter, sans-serif",
      color: goldAccent,
      fontWeight: "800",
      textTransform: "uppercase",
      letterSpacing: 1,
      enabled: true,
    },
    {
      id: "win-name",
      kind: "text",
      type: "name",
      label: "Winner Name",
      text: "{{participant_name}}",
      xPercent: 50,
      yPercent: 47,
      fontSize: 64,
      fontFamily: "Georgia, serif",
      color: isDark ? "#f8fafc" : "#1e3a8a",
      fontWeight: "700",
      fontStyle: "italic",
      enabled: true,
    },
    {
      id: "win-divider",
      kind: "shape",
      type: "divider",
      label: "Gold Winner Rule",
      text: "",
      xPercent: 50,
      yPercent: 55,
      fontSize: 12,
      fontFamily: "Inter, sans-serif",
      color: goldAccent,
      fontWeight: "400",
      widthPercent: 44,
      heightPercent: 0.45,
      shapeType: "line",
      opacity: 0.9,
      enabled: true,
    },
    {
      id: "win-team",
      kind: "text",
      type: "custom_text",
      label: "Winning Team & College",
      text: "Team: {{team_name}}  •  {{college_name}}",
      xPercent: 50,
      yPercent: 62,
      fontSize: 20,
      fontFamily: "Inter, sans-serif",
      color: accentBlue,
      fontWeight: "700",
      enabled: true,
    },
    {
      id: "win-project",
      kind: "text",
      type: "custom_text",
      label: "Winning Project Title",
      text: "Project: {{project_title}}",
      xPercent: 50,
      yPercent: 69,
      fontSize: 17,
      fontFamily: "Georgia, serif",
      color: mutedInk,
      fontWeight: "600",
      fontStyle: "italic",
      enabled: true,
    },
    ...(!hasDate
      ? [
          {
            id: "win-date",
            kind: "text" as const,
            type: "date" as const,
            label: "Issue Date",
            text: "Issued on {{issue_date}}",
            xPercent: 20,
            yPercent: 85,
            fontSize: 14,
            fontFamily: "Inter, sans-serif",
            color: mutedInk,
            fontWeight: "600",
            enabled: true,
          },
        ]
      : []),
    {
      id: "win-qr",
      kind: "qr",
      type: "qr",
      label: "Verification QR Badge",
      text: "VERIFY: {{certificate_id}}",
      xPercent: 50,
      yPercent: 85,
      fontSize: 12,
      fontFamily: "monospace",
      color: goldAccent,
      fontWeight: "700",
      widthPercent: 22,
      heightPercent: 10,
      enabled: true,
    },
    ...(!hasSignatures
      ? [
          {
            id: "win-signatures",
            kind: "text" as const,
            type: "signatures" as const,
            label: "Faculty Signatures",
            text: "Head of Department  •  Dean",
            xPercent: 80,
            yPercent: 85,
            fontSize: 14,
            fontFamily: "Inter, sans-serif",
            color: primaryInk,
            fontWeight: "600",
            enabled: true,
          },
        ]
      : []),
  ];

  return {
    ...baseConfig,
    borderStyle: baseConfig.borderStyle || "classic_double",
    borderColor: baseConfig.borderColor || "#2563eb",
    elements: winnerElements,
  };
}

export const HELPER_ROLES = { judge: "Judge", mentor: "Mentor", volunteer: "Volunteer" } as const;

/** People who are not in a squad: judges, mentors and volunteers. One name for each line. */
export function buildHelperRecipients(type: keyof typeof HELPER_ROLES, lines: string, event: Event | undefined): CertificateRecipient[] {
  const seen = new Set<string>();
  return lines.split(/\r?\n/).flatMap((line) => {
    const cells = line.split(",").map((p) => p.trim());
    const name = cells[0];
    const key = name.toLowerCase();
    if (!name || seen.has(key)) return [];
    seen.add(key);
    const code = certificateCodeFor(type, event?.id || "", key, event?.certificateSeed);
    return [
      {
        id: `rec-${type}-${code}`,
        name,
        email: cells.find((c) => isValidEmail(c)) || "",
        teamName: "",
        collegeName: "",
        awardRole: HELPER_ROLES[type],
        certificateType: type,
        certificateCode: code,
        verificationHash: generateVerificationHash(code, name, event?.id || "", HELPER_ROLES[type]),
        issueDate: new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }),
        source: "imported" as const,
      },
    ];
  });
}

/** The same design, with words that fit someone who helped. */
export function buildHelperTemplate(base: CertificateConfig, type: keyof typeof HELPER_ROLES): CertificateConfig {
  return {
    ...base,
    elements: base.elements
      // A helper has no squad, project or place.
      .filter((el) => !/\{\{(team_name|project_title|leaderboard_\w+)\}\}/i.test(el.text))
      .map((el) => ({
        ...el,
        text:
          el.type === "role"
            ? `for their work as a ${HELPER_ROLES[type].toLowerCase()} at {{event_title}}`
            : el.text.replace(/certificate of (active )?participation/i, (found) =>
                found === found.toUpperCase() ? "CERTIFICATE OF APPRECIATION" : "Certificate of Appreciation"
              ),
      })),
  };
}

/** For the public check page, which knows only the name, event, role and date. */
export function publicTemplate(): Omit<CertificateConfig, "eventId"> {
  const { config } = CERTIFICATE_TEMPLATES[0];
  return {
    ...config,
    elements: config.elements
      .filter((el) => !["institution", "signatures", "signature_img", "logo"].includes(el.type) && !/\{\{(team_name|college_name|project_title)\}\}/i.test(el.text))
      .map((el) => ({
        ...el,
        text: el.type === "role" ? "{{leaderboard_place}} at {{event_title}}" : el.text.replace(/certificate of participation/i, "CERTIFICATE"),
      })),
  };
}

/**
 * Generates N personalized certificate objects from 1 sample certificate template in a single batch.
 */
export function generateBulkCertificates(
  templateConfig: CertificateConfig,
  recipients: CertificateRecipient[],
  eventTitle: string,
  batchType: CertificateBatchType = "participation"
): GeneratedCertificate[] {
  const now = new Date().toISOString();
  const frozenTemplate: CertificateConfig = {
    ...templateConfig,
    elements: templateConfig.elements.map((el) => ({ ...el })),
  };

  return recipients.map((recipient, idx) => ({
    id: `cert-${batchType}-${recipient.certificateCode}-${idx}`,
    eventId: templateConfig.eventId,
    eventTitle,
    batchType,
    recipient: {
      ...recipient,
      certificateType: batchType,
    },
    generatedAt: now,
    templateSnapshot: frozenTemplate,
  }));
}

/**
 * Creates a pre-filled mailto: dispatch link for sending a certificate directly to a
 * participant or winner's registered email address.
 */
export function buildMailtoLink(cert: GeneratedCertificate): string {
  const isWinner = cert.batchType === "winner";
  const subject = isWinner
    ? `🏆 Winner Certificate — ${cert.recipient.leaderboardPlace || cert.recipient.awardRole} (${cert.eventTitle})`
    : `Your certificate — ${cert.eventTitle}`;

  const verifyUrl = buildCertificateVerifyUrl(cert.recipient.certificateCode);
  const bodyLines = [
    `Dear ${cert.recipient.name},`,
    "",
    isWinner
      ? `Congratulations on securing ${cert.recipient.leaderboardPlace || cert.recipient.awardRole} at ${cert.eventTitle}!`
      : cert.batchType === "participation"
      ? `Thank you for participating in ${cert.eventTitle}!`
      : `Thank you for your work as a ${cert.recipient.awardRole.toLowerCase()} at ${cert.eventTitle}!`,
    "",
    ...(cert.recipient.teamName ? [`Team: ${cert.recipient.teamName}`] : []),
    ...(isWinner && cert.recipient.projectTitle
      ? [`Project Title: ${cert.recipient.projectTitle}`]
      : []),
    ...(cert.recipient.collegeName ? [`College: ${cert.recipient.collegeName}`] : []),
    `Certificate ID: ${cert.recipient.certificateCode}`,
    `View and check it: ${verifyUrl}`,
    "",
    "You can open it there, download it and add it to your LinkedIn profile.",
    "",
    "Warm regards,",
    "The organising team",
  ];

  return `mailto:${encodeURIComponent(cert.recipient.email)}?subject=${encodeURIComponent(
    subject
  )}&body=${encodeURIComponent(bodyLines.join("\n"))}`;
}

export interface TeamLeadCertBatch {
  teamKey: string;
  teamName: string;
  eventTitle: string;
  batchType: CertificateBatchType;
  leaderName: string;
  leaderEmail: string;
  memberCerts: GeneratedCertificate[];
}

/**
 * Groups generated certificates by Squad/Team and resolves each team's
 * Team Lead email so an organizer can dispatch all members' certificates
 * to their Team Lead in a single batch click.
 */
export function buildTeamLeadCertificateBatches(
  certs: GeneratedCertificate[],
  teams: RegisteredTeam[]
): TeamLeadCertBatch[] {
  const grouped = new Map<string, TeamLeadCertBatch>();

  for (const cert of certs) {
    const teamName = (cert.recipient.teamName || cert.recipient.name || "Individual Squad").trim();
    const normTeam = teamName.toLowerCase();
    const key = `${cert.eventId}::${cert.batchType}::${normTeam}`;

    let bucket = grouped.get(key);
    if (!bucket) {
      const matchedTeam = teams.find(
        (t) =>
          t.eventId === cert.eventId &&
          t.teamName.trim().toLowerCase() === normTeam
      );
      const leaderEmail =
        matchedTeam?.leaderEmail?.trim() ||
        matchedTeam?.members?.find((m) => m.email?.includes("@"))?.email?.trim() ||
        cert.recipient.email?.trim() ||
        "";
      const leaderName =
        matchedTeam?.leaderName?.trim() ||
        cert.recipient.name;

      bucket = {
        teamKey: key,
        teamName,
        eventTitle: cert.eventTitle,
        batchType: cert.batchType,
        leaderName,
        leaderEmail,
        memberCerts: [],
      };
      grouped.set(key, bucket);
    }

    // Upgrade leaderEmail if initial member didn't have one
    if (!bucket.leaderEmail && cert.recipient.email?.includes("@")) {
      bucket.leaderEmail = cert.recipient.email.trim();
    }

    bucket.memberCerts.push(cert);
  }

  return Array.from(grouped.values());
}

/**
 * Builds a single mailto: URI addressed to the Team Lead containing verification & download
 * links for every member of their squad.
 */
export function buildTeamLeadMailtoLink(
  batch: TeamLeadCertBatch,
  origin: string = SITE_URL
): string {
  const cleanOrigin = origin.replace(/\/+$/, "");
  const isWinner = batch.batchType === "winner";
  const subject = isWinner
    ? `🏆 Winner Certificates for Team ${batch.teamName} — ${batch.eventTitle}`
    : `Team Certificates for ${batch.teamName} (${batch.memberCerts.length} Members) — ${batch.eventTitle}`;

  const memberLines = batch.memberCerts.map((c, idx) => {
    const verifyUrl = `${cleanOrigin}/verify/${encodeURIComponent(c.recipient.certificateCode)}`;
    return `${idx + 1}. ${c.recipient.name} — ${c.recipient.leaderboardPlace || c.recipient.awardRole}\n   Cert ID: ${c.recipient.certificateCode}\n   Download / Verify: ${verifyUrl}`;
  });

  const bodyLines = [
    `Dear ${batch.leaderName} (Team Lead — ${batch.teamName}),`,
    "",
    `All ${batch.memberCerts.length} official certificates for your squad in ${batch.eventTitle} are ready:`,
    "",
    ...memberLines,
    "",
    "Please share these individual verification & download links with your team members.",
    "",
    "Warm regards,",
    "Event Organizing Committee • Feztra",
  ];

  return `mailto:${encodeURIComponent(batch.leaderEmail)}?subject=${encodeURIComponent(
    subject
  )}&body=${encodeURIComponent(bodyLines.join("\n"))}`;
}

/**
 * Parses CSV or newline-separated student names into CertificateRecipient objects.
 * Supports:
 * - "Aarav Sharma" (1 name per line)
 * - "Aarav Sharma, Team Alpha, NIT Trichy, Winner, aarav@nitt.edu" (CSV columns)
 */
export function parseRecipientsFromText(
  rawText: string,
  eventId: string,
  defaultCollege: string = "",
  seed = ""
): CertificateRecipient[] {
  const issueDate = new Date().toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
  });

  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const results: CertificateRecipient[] = [];

  lines.forEach((line, idx) => {
    // Skip CSV header row if present
    if (idx === 0 && /^name\s*,/i.test(line)) return;

    const cells = line.split(",").map((p) => p.trim());
    const parts = cells.filter((p, i) => i === 0 || !isValidEmail(p));
    const name = parts[0];
    if (!name) return;

    const teamName = parts[1] || `Squad ${String(idx + 1).padStart(2, "0")}`;
    const collegeName = parts[2] || defaultCollege;
    const awardRole = parts[3] || "Certificate of Active Participation";
    // Any column that looks like an email is used. A missing one stays empty.
    const email = cells.slice(1).find((p) => isValidEmail(p)) || "";
    const code = certificateCodeFor(
      "participation",
      eventId,
      `extra|${name.toLowerCase()}::${teamName.toLowerCase()}`,
      seed
    );

    results.push({
      id: `rec-imp-${Date.now()}-${idx}`,
      name,
      email,
      teamName,
      collegeName,
      awardRole,
      certificateCode: code,
      verificationHash: generateVerificationHash(code, name, eventId, awardRole),
      issueDate,
      source: "imported",
    });
  });

  return results;
}

/**
 * 5 Designer Canva-Grade Certificate Templates
 */
export interface CertificateTemplatePreset {
  id: string;
  name: string;
  tagline: string;
  previewBg: string;
  previewAccent: string;
  config: Omit<CertificateConfig, "eventId">;
}

export const CERTIFICATE_TEMPLATES: CertificateTemplatePreset[] = [
  {
    id: "festra_blue",
    name: "Feztra Electric Blue",
    tagline: "Crisp white & electric blue modern institutional style",
    previewBg: "linear-gradient(135deg, #ffffff 0%, #eff6ff 100%)",
    previewAccent: "#2563eb",
    config: {
      templateId: "festra_blue",
      backgroundDataUrl: "",
      backgroundColor: "#ffffff",
      backgroundGradient: "linear-gradient(135deg, #ffffff 0%, #f0f7ff 55%, #e0edff 100%)",
      borderStyle: "modern_accent",
      borderColor: "#2563eb",
      accentColor: "#1d4ed8",
      width: CERT_CANVAS_WIDTH,
      height: CERT_CANVAS_HEIGHT,
      elements: [
        {
          id: "el-seal",
          kind: "badge",
          type: "seal",
          label: "Institutional Crest",
          text: "",
          xPercent: 10,
          yPercent: 16,
          fontSize: 16,
          fontFamily: "Inter, sans-serif",
          color: "#2563eb",
          fontWeight: "700",
          widthPercent: 9,
          heightPercent: 12.5,
          badgeStyle: "blue_crest",
          opacity: 1,
          enabled: true,
        },
        {
          id: "el-institution",
          kind: "text",
          type: "institution",
          label: "Host College / Institution",
          text: "{{host_college}}",
          xPercent: 50,
          yPercent: 15,
          fontSize: 16,
          fontFamily: "Inter, sans-serif",
          color: "#2563eb",
          fontWeight: "700",
          letterSpacing: 2.5,
          textTransform: "uppercase",
          enabled: true,
        },
        {
          id: "el-title",
          kind: "text",
          type: "event",
          label: "Certificate Title",
          text: "CERTIFICATE OF PARTICIPATION",
          xPercent: 50,
          yPercent: 25,
          fontSize: 50,
          fontFamily: "'Festra Certificate', 'Lilita One', sans-serif",
          color: "#0f172a",
          fontWeight: "900",
          letterSpacing: 2,
          textTransform: "uppercase",
          enabled: true,
        },
        {
          id: "el-presented",
          kind: "text",
          type: "custom_text",
          label: "Subtitle Lead-in",
          text: "THIS CREDENTIAL IS PROUDLY PRESENTED TO",
          xPercent: 50,
          yPercent: 35,
          fontSize: 15,
          fontFamily: "Inter, sans-serif",
          color: "#64748b",
          fontWeight: "600",
          letterSpacing: 3,
          textTransform: "uppercase",
          enabled: true,
        },
        {
          id: "el-name",
          kind: "text",
          type: "name",
          label: "Participant Name",
          text: "{{participant_name}}",
          xPercent: 50,
          yPercent: 47,
          fontSize: 64,
          fontFamily: "Georgia, serif",
          color: "#1e3a8a",
          fontWeight: "700",
          fontStyle: "italic",
          enabled: true,
        },
        {
          id: "el-divider",
          kind: "shape",
          type: "divider",
          label: "Name Underline Accent",
          text: "",
          xPercent: 50,
          yPercent: 55,
          fontSize: 12,
          fontFamily: "Inter, sans-serif",
          color: "#2563eb",
          fontWeight: "400",
          widthPercent: 42,
          heightPercent: 0.45,
          shapeType: "line",
          opacity: 0.85,
          enabled: true,
        },
        {
          id: "el-role",
          kind: "text",
          type: "role",
          label: "Achievement / Award",
          text: "For Actively Participating in {{event_title}}",
          xPercent: 50,
          yPercent: 62,
          fontSize: 24,
          fontFamily: "Inter, sans-serif",
          color: "#2563eb",
          fontWeight: "700",
          enabled: true,
        },
        {
          id: "el-meta",
          kind: "text",
          type: "custom_text",
          label: "Citation / Event Description",
          text: "In recognition of dedication, creativity & active contribution during the event.",
          xPercent: 50,
          yPercent: 69,
          fontSize: 17,
          fontFamily: "Inter, sans-serif",
          color: "#475569",
          fontWeight: "500",
          enabled: true,
        },
        {
          id: "el-date",
          kind: "text",
          type: "date",
          label: "Issue Date",
          text: "Issued on {{issue_date}}",
          xPercent: 20,
          yPercent: 85,
          fontSize: 15,
          fontFamily: "Inter, sans-serif",
          color: "#475569",
          fontWeight: "600",
          enabled: true,
        },
        {
          id: "el-qr",
          kind: "qr",
          type: "qr",
          label: "Verification QR Badge",
          text: "VERIFY: {{certificate_id}}",
          xPercent: 50,
          yPercent: 85,
          fontSize: 12,
          fontFamily: "monospace",
          color: "#1e3a8a",
          fontWeight: "700",
          widthPercent: 22,
          heightPercent: 10,
          enabled: true,
        },
        {
          id: "el-signatures",
          kind: "text",
          type: "signatures",
          label: "Faculty Signatures",
          text: "Head of Department  •  Dean",
          xPercent: 80,
          yPercent: 85,
          fontSize: 15,
          fontFamily: "Inter, sans-serif",
          color: "#0f172a",
          fontWeight: "600",
          enabled: true,
        },
      ],
    },
  },
  {
    id: "classic_navy",
    name: "Classic Royal Gold",
    tagline: "Timeless university diploma with gold foil seal",
    previewBg: "linear-gradient(135deg, #fffdf7 0%, #fef9e7 100%)",
    previewAccent: "#b45309",
    config: {
      templateId: "classic_navy",
      backgroundDataUrl: "",
      backgroundColor: "#fffdf7",
      backgroundGradient: "radial-gradient(circle at 50% 45%, #ffffff 0%, #fdf8ec 70%, #f5ebd1 100%)",
      borderStyle: "classic_double",
      borderColor: "#b45309",
      accentColor: "#1e3a8a",
      width: CERT_CANVAS_WIDTH,
      height: CERT_CANVAS_HEIGHT,
      elements: [
        {
          id: "el-seal",
          kind: "badge",
          type: "seal",
          label: "Gold Excellence Seal",
          text: "",
          xPercent: 86,
          yPercent: 20,
          fontSize: 16,
          fontFamily: "Georgia, serif",
          color: "#d97706",
          fontWeight: "700",
          widthPercent: 11,
          heightPercent: 15,
          badgeStyle: "gold_seal",
          opacity: 1,
          enabled: true,
        },
        {
          id: "el-institution",
          kind: "text",
          type: "institution",
          label: "Host College / Institution",
          text: "{{host_college}}",
          xPercent: 50,
          yPercent: 16,
          fontSize: 17,
          fontFamily: "Georgia, serif",
          color: "#92400e",
          fontWeight: "700",
          letterSpacing: 3,
          textTransform: "uppercase",
          enabled: true,
        },
        {
          id: "el-title",
          kind: "text",
          type: "event",
          label: "Certificate Title",
          text: "Certificate of Excellence",
          xPercent: 50,
          yPercent: 27,
          fontSize: 54,
          fontFamily: "Georgia, serif",
          color: "#1e293b",
          fontWeight: "700",
          enabled: true,
        },
        {
          id: "el-presented",
          kind: "text",
          type: "custom_text",
          label: "Subtitle Lead-in",
          text: "THIS IS TO CERTIFY THAT",
          xPercent: 50,
          yPercent: 37,
          fontSize: 15,
          fontFamily: "Inter, sans-serif",
          color: "#78716c",
          fontWeight: "600",
          letterSpacing: 4,
          enabled: true,
        },
        {
          id: "el-name",
          kind: "text",
          type: "name",
          label: "Participant Name",
          text: "{{participant_name}}",
          xPercent: 50,
          yPercent: 49,
          fontSize: 64,
          fontFamily: "Georgia, serif",
          color: "#1e3a8a",
          fontWeight: "700",
          fontStyle: "italic",
          enabled: true,
        },
        {
          id: "el-divider",
          kind: "shape",
          type: "divider",
          label: "Gold Divider",
          text: "",
          xPercent: 50,
          yPercent: 57,
          fontSize: 12,
          fontFamily: "Inter, sans-serif",
          color: "#d97706",
          fontWeight: "400",
          widthPercent: 45,
          heightPercent: 0.4,
          shapeType: "line",
          opacity: 0.9,
          enabled: true,
        },
        {
          id: "el-role",
          kind: "text",
          type: "role",
          label: "Achievement / Award",
          text: "For Actively Participating in {{event_title}}",
          xPercent: 50,
          yPercent: 64,
          fontSize: 22,
          fontFamily: "Georgia, serif",
          color: "#92400e",
          fontWeight: "700",
          enabled: true,
        },
        {
          id: "el-meta",
          kind: "text",
          type: "custom_text",
          label: "Citation / Event Description",
          text: "In recognition of dedication, creativity & active contribution during the event.",
          xPercent: 50,
          yPercent: 71,
          fontSize: 16,
          fontFamily: "Inter, sans-serif",
          color: "#57534e",
          fontWeight: "500",
          enabled: true,
        },
        {
          id: "el-date",
          kind: "text",
          type: "date",
          label: "Issue Date",
          text: "Date: {{issue_date}}",
          xPercent: 20,
          yPercent: 85,
          fontSize: 15,
          fontFamily: "Georgia, serif",
          color: "#44403c",
          fontWeight: "600",
          enabled: true,
        },
        {
          id: "el-qr",
          kind: "qr",
          type: "qr",
          label: "Verification QR Badge",
          text: "VERIFY: {{certificate_id}}",
          xPercent: 50,
          yPercent: 85,
          fontSize: 12,
          fontFamily: "monospace",
          color: "#78350f",
          fontWeight: "700",
          widthPercent: 22,
          heightPercent: 10,
          enabled: true,
        },
        {
          id: "el-signatures",
          kind: "text",
          type: "signatures",
          label: "Faculty Signatures",
          text: "Head of Department  •  Dean",
          xPercent: 80,
          yPercent: 85,
          fontSize: 14,
          fontFamily: "Georgia, serif",
          color: "#1c1917",
          fontWeight: "600",
          enabled: true,
        },
      ],
    },
  },
  {
    id: "minimal_exec",
    name: "Minimal Swiss White",
    tagline: "Ultra-clean gallery typography with razor lines",
    previewBg: "#ffffff",
    previewAccent: "#0f172a",
    config: {
      templateId: "minimal_exec",
      backgroundDataUrl: "",
      backgroundColor: "#ffffff",
      backgroundGradient: "linear-gradient(180deg, #ffffff 0%, #f8fafc 100%)",
      borderStyle: "minimal_line",
      borderColor: "#0f172a",
      accentColor: "#2563eb",
      width: CERT_CANVAS_WIDTH,
      height: CERT_CANVAS_HEIGHT,
      elements: [
        {
          id: "el-institution",
          kind: "text",
          type: "institution",
          label: "Host College / Institution",
          text: "{{host_college}}",
          xPercent: 50,
          yPercent: 16,
          fontSize: 15,
          fontFamily: "Inter, sans-serif",
          color: "#64748b",
          fontWeight: "700",
          letterSpacing: 4,
          textTransform: "uppercase",
          enabled: true,
        },
        {
          id: "el-title",
          kind: "text",
          type: "event",
          label: "Certificate Title",
          text: "CERTIFICATE OF RECOGNITION",
          xPercent: 50,
          yPercent: 27,
          fontSize: 44,
          fontFamily: "Inter, sans-serif",
          color: "#0f172a",
          fontWeight: "900",
          letterSpacing: 3,
          textTransform: "uppercase",
          enabled: true,
        },
        {
          id: "el-name",
          kind: "text",
          type: "name",
          label: "Participant Name",
          text: "{{participant_name}}",
          xPercent: 50,
          yPercent: 48,
          fontSize: 66,
          fontFamily: "Inter, sans-serif",
          color: "#0f172a",
          fontWeight: "800",
          enabled: true,
        },
        {
          id: "el-divider",
          kind: "shape",
          type: "divider",
          label: "Minimal Accent Rule",
          text: "",
          xPercent: 50,
          yPercent: 56,
          fontSize: 12,
          fontFamily: "Inter, sans-serif",
          color: "#0f172a",
          fontWeight: "400",
          widthPercent: 24,
          heightPercent: 0.4,
          shapeType: "line",
          opacity: 1,
          enabled: true,
        },
        {
          id: "el-role",
          kind: "text",
          type: "role",
          label: "Achievement / Award",
          text: "For Actively Participating in {{event_title}}",
          xPercent: 50,
          yPercent: 64,
          fontSize: 22,
          fontFamily: "Inter, sans-serif",
          color: "#2563eb",
          fontWeight: "700",
          enabled: true,
        },
        {
          id: "el-meta",
          kind: "text",
          type: "custom_text",
          label: "Citation / Event Description",
          text: "In recognition of dedication, creativity & active contribution during the event.",
          xPercent: 50,
          yPercent: 71,
          fontSize: 16,
          fontFamily: "monospace",
          color: "#64748b",
          fontWeight: "500",
          enabled: true,
        },
        {
          id: "el-date",
          kind: "text",
          type: "date",
          label: "Issue Date",
          text: "{{issue_date}}",
          xPercent: 20,
          yPercent: 86,
          fontSize: 14,
          fontFamily: "monospace",
          color: "#475569",
          fontWeight: "600",
          enabled: true,
        },
        {
          id: "el-qr",
          kind: "qr",
          type: "qr",
          label: "Verification QR Badge",
          text: "VERIFY: {{certificate_id}}",
          xPercent: 50,
          yPercent: 86,
          fontSize: 12,
          fontFamily: "monospace",
          color: "#0f172a",
          fontWeight: "700",
          widthPercent: 22,
          heightPercent: 10,
          enabled: true,
        },
        {
          id: "el-signatures",
          kind: "text",
          type: "signatures",
          label: "Faculty Signatures",
          text: "Convener",
          xPercent: 80,
          yPercent: 86,
          fontSize: 14,
          fontFamily: "Inter, sans-serif",
          color: "#0f172a",
          fontWeight: "600",
          enabled: true,
        },
      ],
    },
  },
  {
    id: "emerald_academic",
    name: "Emerald Academic",
    tagline: "Ornate corner frames for symposiums & papers",
    previewBg: "linear-gradient(135deg, #f0fdf4 0%, #ffffff 100%)",
    previewAccent: "#059669",
    config: {
      templateId: "emerald_academic",
      backgroundDataUrl: "",
      backgroundColor: "#f8faf9",
      backgroundGradient: "linear-gradient(135deg, #ecfdf5 0%, #ffffff 50%, #f0fdf4 100%)",
      borderStyle: "ornate_corners",
      borderColor: "#059669",
      accentColor: "#047857",
      width: CERT_CANVAS_WIDTH,
      height: CERT_CANVAS_HEIGHT,
      elements: [
        {
          id: "el-seal",
          kind: "badge",
          type: "seal",
          label: "Star Ribbon Crest",
          text: "",
          xPercent: 50,
          yPercent: 13,
          fontSize: 16,
          fontFamily: "Inter, sans-serif",
          color: "#059669",
          fontWeight: "700",
          widthPercent: 8,
          heightPercent: 11,
          badgeStyle: "star_ribbon",
          opacity: 1,
          enabled: true,
        },
        {
          id: "el-institution",
          kind: "text",
          type: "institution",
          label: "Host College / Institution",
          text: "{{host_college}}",
          xPercent: 50,
          yPercent: 22,
          fontSize: 16,
          fontFamily: "Inter, sans-serif",
          color: "#047857",
          fontWeight: "700",
          letterSpacing: 3,
          textTransform: "uppercase",
          enabled: true,
        },
        {
          id: "el-title",
          kind: "text",
          type: "event",
          label: "Certificate Title",
          text: "Certificate of Merit",
          xPercent: 50,
          yPercent: 32,
          fontSize: 52,
          fontFamily: "Georgia, serif",
          color: "#064e3b",
          fontWeight: "700",
          enabled: true,
        },
        {
          id: "el-name",
          kind: "text",
          type: "name",
          label: "Participant Name",
          text: "{{participant_name}}",
          xPercent: 50,
          yPercent: 50,
          fontSize: 62,
          fontFamily: "Georgia, serif",
          color: "#0f172a",
          fontWeight: "700",
          fontStyle: "italic",
          enabled: true,
        },
        {
          id: "el-divider",
          kind: "shape",
          type: "divider",
          label: "Emerald Rule",
          text: "",
          xPercent: 50,
          yPercent: 58,
          fontSize: 12,
          fontFamily: "Inter, sans-serif",
          color: "#059669",
          fontWeight: "400",
          widthPercent: 40,
          heightPercent: 0.4,
          shapeType: "line",
          opacity: 0.85,
          enabled: true,
        },
        {
          id: "el-role",
          kind: "text",
          type: "role",
          label: "Achievement / Award",
          text: "For Actively Participating in {{event_title}}",
          xPercent: 50,
          yPercent: 65,
          fontSize: 22,
          fontFamily: "Inter, sans-serif",
          color: "#047857",
          fontWeight: "700",
          enabled: true,
        },
        {
          id: "el-meta",
          kind: "text",
          type: "custom_text",
          label: "Citation / Event Description",
          text: "In recognition of dedication, creativity & active contribution during the event.",
          xPercent: 50,
          yPercent: 72,
          fontSize: 16,
          fontFamily: "Inter, sans-serif",
          color: "#475569",
          fontWeight: "500",
          enabled: true,
        },
        {
          id: "el-date",
          kind: "text",
          type: "date",
          label: "Issue Date",
          text: "Issued {{issue_date}}",
          xPercent: 20,
          yPercent: 86,
          fontSize: 14,
          fontFamily: "Inter, sans-serif",
          color: "#334155",
          fontWeight: "600",
          enabled: true,
        },
        {
          id: "el-qr",
          kind: "qr",
          type: "qr",
          label: "Verification QR Badge",
          text: "VERIFY: {{certificate_id}}",
          xPercent: 50,
          yPercent: 86,
          fontSize: 12,
          fontFamily: "monospace",
          color: "#065f46",
          fontWeight: "700",
          widthPercent: 22,
          heightPercent: 10,
          enabled: true,
        },
        {
          id: "el-signatures",
          kind: "text",
          type: "signatures",
          label: "Faculty Signatures",
          text: "Chair  •  Dean",
          xPercent: 80,
          yPercent: 86,
          fontSize: 14,
          fontFamily: "Inter, sans-serif",
          color: "#064e3b",
          fontWeight: "600",
          enabled: true,
        },
      ],
    },
  },
  {
    id: "cyber_dark",
    name: "Midnight Hackathon",
    tagline: "High-contrast obsidian slate with neon blue accents",
    previewBg: "linear-gradient(135deg, #0f172a 0%, #1e293b 100%)",
    previewAccent: "#38bdf8",
    config: {
      templateId: "cyber_dark",
      backgroundDataUrl: "",
      backgroundColor: "#0f172a",
      backgroundGradient: "radial-gradient(circle at 50% 30%, #1e293b 0%, #0f172a 65%, #020617 100%)",
      borderStyle: "modern_accent",
      borderColor: "#38bdf8",
      accentColor: "#3b82f6",
      width: CERT_CANVAS_WIDTH,
      height: CERT_CANVAS_HEIGHT,
      elements: [
        {
          id: "el-seal",
          kind: "badge",
          type: "seal",
          label: "Verified Stamp",
          text: "",
          xPercent: 87,
          yPercent: 18,
          fontSize: 16,
          fontFamily: "Inter, sans-serif",
          color: "#38bdf8",
          fontWeight: "700",
          widthPercent: 10,
          heightPercent: 14,
          badgeStyle: "verified_stamp",
          opacity: 1,
          enabled: true,
        },
        {
          id: "el-institution",
          kind: "text",
          type: "institution",
          label: "Host College / Institution",
          text: "{{host_college}}",
          xPercent: 50,
          yPercent: 16,
          fontSize: 16,
          fontFamily: "monospace",
          color: "#38bdf8",
          fontWeight: "700",
          letterSpacing: 3,
          textTransform: "uppercase",
          enabled: true,
        },
        {
          id: "el-title",
          kind: "text",
          type: "event",
          label: "Certificate Title",
          text: "CERTIFICATE OF ACHIEVEMENT",
          xPercent: 50,
          yPercent: 27,
          fontSize: 54,
          fontFamily: "'Festra Certificate', 'Lilita One', sans-serif",
          color: "#ffffff",
          fontWeight: "900",
          letterSpacing: 2,
          textTransform: "uppercase",
          enabled: true,
        },
        {
          id: "el-name",
          kind: "text",
          type: "name",
          label: "Participant Name",
          text: "{{participant_name}}",
          xPercent: 50,
          yPercent: 48,
          fontSize: 64,
          fontFamily: "Georgia, serif",
          color: "#f8fafc",
          fontWeight: "700",
          enabled: true,
        },
        {
          id: "el-divider",
          kind: "shape",
          type: "divider",
          label: "Neon Blue Accent",
          text: "",
          xPercent: 50,
          yPercent: 56,
          fontSize: 12,
          fontFamily: "Inter, sans-serif",
          color: "#38bdf8",
          fontWeight: "400",
          widthPercent: 42,
          heightPercent: 0.45,
          shapeType: "line",
          opacity: 0.9,
          enabled: true,
        },
        {
          id: "el-role",
          kind: "text",
          type: "role",
          label: "Achievement / Award",
          text: "For Actively Participating in {{event_title}}",
          xPercent: 50,
          yPercent: 63,
          fontSize: 23,
          fontFamily: "Inter, sans-serif",
          color: "#38bdf8",
          fontWeight: "700",
          enabled: true,
        },
        {
          id: "el-meta",
          kind: "text",
          type: "custom_text",
          label: "Citation / Event Description",
          text: "In recognition of dedication, creativity & active contribution during the event.",
          xPercent: 50,
          yPercent: 70,
          fontSize: 16,
          fontFamily: "Inter, sans-serif",
          color: "#94a3b8",
          fontWeight: "500",
          enabled: true,
        },
        {
          id: "el-date",
          kind: "text",
          type: "date",
          label: "Issue Date",
          text: "Issued on {{issue_date}}",
          xPercent: 20,
          yPercent: 86,
          fontSize: 14,
          fontFamily: "monospace",
          color: "#94a3b8",
          fontWeight: "600",
          enabled: true,
        },
        {
          id: "el-qr",
          kind: "qr",
          type: "qr",
          label: "Verification QR Badge",
          text: "VERIFY: {{certificate_id}}",
          xPercent: 50,
          yPercent: 86,
          fontSize: 12,
          fontFamily: "monospace",
          color: "#38bdf8",
          fontWeight: "700",
          widthPercent: 22,
          heightPercent: 10,
          enabled: true,
        },
        {
          id: "el-signatures",
          kind: "text",
          type: "signatures",
          label: "Faculty Signatures",
          text: "Head of Department  •  Convener",
          xPercent: 80,
          yPercent: 86,
          fontSize: 14,
          fontFamily: "Inter, sans-serif",
          color: "#cbd5e1",
          fontWeight: "600",
          enabled: true,
        },
      ],
    },
  },
  {
    id: "burgundy_diploma",
    name: "Academic Crimson Diploma",
    tagline: "Traditional university diploma look with crimson crest & serif type",
    previewBg: "linear-gradient(135deg, #fffaf8 0%, #fef2f2 100%)",
    previewAccent: "#991b1b",
    config: {
      templateId: "burgundy_diploma",
      backgroundDataUrl: "",
      backgroundColor: "#fffaf8",
      backgroundGradient: "linear-gradient(135deg, #fffaf8 0%, #fef2f2 60%, #fde8e8 100%)",
      borderStyle: "ornate_corners",
      borderColor: "#991b1b",
      accentColor: "#b45309",
      width: CERT_CANVAS_WIDTH,
      height: CERT_CANVAS_HEIGHT,
      elements: [
        {
          id: "el-seal",
          kind: "badge",
          type: "seal",
          label: "Excellence Gold Seal",
          text: "",
          xPercent: 86,
          yPercent: 18,
          fontSize: 16,
          fontFamily: "Georgia, serif",
          color: "#b45309",
          fontWeight: "700",
          widthPercent: 11,
          heightPercent: 15,
          badgeStyle: "gold_seal",
          opacity: 1,
          enabled: true,
        },
        {
          id: "el-institution",
          kind: "text",
          type: "institution",
          label: "University / Institution",
          text: "{{host_college}}",
          xPercent: 50,
          yPercent: 16,
          fontSize: 17,
          fontFamily: "Georgia, serif",
          color: "#991b1b",
          fontWeight: "700",
          letterSpacing: 3,
          textTransform: "uppercase",
          enabled: true,
        },
        {
          id: "el-title",
          kind: "text",
          type: "event",
          label: "Certificate Title",
          text: "Diploma of Honors",
          xPercent: 50,
          yPercent: 28,
          fontSize: 56,
          fontFamily: "'Times New Roman', Times, serif",
          color: "#450a0a",
          fontWeight: "700",
          fontStyle: "italic",
          enabled: true,
        },
        {
          id: "el-name",
          kind: "text",
          type: "name",
          label: "Participant Name",
          text: "{{participant_name}}",
          xPercent: 50,
          yPercent: 48,
          fontSize: 64,
          fontFamily: "Georgia, serif",
          color: "#1c1917",
          fontWeight: "700",
          enabled: true,
        },
        {
          id: "el-divider",
          kind: "shape",
          type: "divider",
          label: "Crimson Gold Rule",
          text: "",
          xPercent: 50,
          yPercent: 56,
          fontSize: 12,
          fontFamily: "Georgia, serif",
          color: "#991b1b",
          fontWeight: "400",
          widthPercent: 38,
          heightPercent: 0.4,
          shapeType: "line",
          opacity: 0.75,
          enabled: true,
        },
        {
          id: "el-role",
          kind: "text",
          type: "role",
          label: "Achievement / Award",
          text: "Awarded for Distinction in {{event_title}}",
          xPercent: 50,
          yPercent: 63,
          fontSize: 22,
          fontFamily: "Georgia, serif",
          color: "#991b1b",
          fontWeight: "700",
          enabled: true,
        },
        {
          id: "el-meta",
          kind: "text",
          type: "custom_text",
          label: "Citation Note",
          text: "Conferred by the Academic Jury & Organizing Committee in recognition of outstanding scholarship.",
          xPercent: 50,
          yPercent: 70,
          fontSize: 16,
          fontFamily: "Georgia, serif",
          color: "#57534e",
          fontWeight: "500",
          enabled: true,
        },
        {
          id: "el-date",
          kind: "text",
          type: "date",
          label: "Issue Date",
          text: "Conferred {{issue_date}}",
          xPercent: 20,
          yPercent: 86,
          fontSize: 14,
          fontFamily: "Georgia, serif",
          color: "#57534e",
          fontWeight: "600",
          enabled: true,
        },
        {
          id: "el-qr",
          kind: "qr",
          type: "qr",
          label: "Verification QR Badge",
          text: "VERIFY: {{certificate_id}}",
          xPercent: 50,
          yPercent: 86,
          fontSize: 12,
          fontFamily: "monospace",
          color: "#991b1b",
          fontWeight: "700",
          widthPercent: 22,
          heightPercent: 10,
          enabled: true,
        },
        {
          id: "el-signatures",
          kind: "text",
          type: "signatures",
          label: "Dean Signatures",
          text: "Dean  •  Head of Department",
          xPercent: 80,
          yPercent: 86,
          fontSize: 14,
          fontFamily: "Georgia, serif",
          color: "#450a0a",
          fontWeight: "600",
          enabled: true,
        },
      ],
    },
  },
  {
    id: "lavender_summit",
    name: "Tech Summit Ribbon",
    tagline: "Canva-style vertical violet accent ribbon with crisp geometric typography",
    previewBg: "linear-gradient(135deg, #faf5ff 0%, #eef2ff 100%)",
    previewAccent: "#6d28d9",
    config: {
      templateId: "lavender_summit",
      backgroundDataUrl: "",
      backgroundColor: "#faf5ff",
      backgroundGradient: "linear-gradient(135deg, #ffffff 0%, #f5f3ff 65%, #e0e7ff 100%)",
      borderStyle: "ribbon_sidebar",
      borderColor: "#6d28d9",
      accentColor: "#4f46e5",
      width: CERT_CANVAS_WIDTH,
      height: CERT_CANVAS_HEIGHT,
      elements: [
        {
          id: "el-seal",
          kind: "badge",
          type: "seal",
          label: "Summit Verified Crest",
          text: "",
          xPercent: 86,
          yPercent: 19,
          fontSize: 16,
          fontFamily: "Inter, sans-serif",
          color: "#6d28d9",
          fontWeight: "700",
          widthPercent: 10,
          heightPercent: 14,
          badgeStyle: "verified_stamp",
          opacity: 1,
          enabled: true,
        },
        {
          id: "el-institution",
          kind: "text",
          type: "institution",
          label: "Host Organization",
          text: "{{host_college}}",
          xPercent: 52,
          yPercent: 16,
          fontSize: 15,
          fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
          color: "#6d28d9",
          fontWeight: "700",
          letterSpacing: 3,
          textTransform: "uppercase",
          enabled: true,
        },
        {
          id: "el-title",
          kind: "text",
          type: "event",
          label: "Certificate Title",
          text: "CERTIFICATE OF PARTICIPATION",
          xPercent: 52,
          yPercent: 27,
          fontSize: 48,
          fontFamily: "Inter, sans-serif",
          color: "#1e1b4b",
          fontWeight: "800",
          letterSpacing: 1,
          textTransform: "uppercase",
          enabled: true,
        },
        {
          id: "el-name",
          kind: "text",
          type: "name",
          label: "Participant Name",
          text: "{{participant_name}}",
          xPercent: 52,
          yPercent: 48,
          fontSize: 64,
          fontFamily: "Inter, sans-serif",
          color: "#312e81",
          fontWeight: "800",
          enabled: true,
        },
        {
          id: "el-divider",
          kind: "shape",
          type: "divider",
          label: "Violet Pill Accent",
          text: "",
          xPercent: 52,
          yPercent: 56,
          fontSize: 12,
          fontFamily: "Inter, sans-serif",
          color: "#6d28d9",
          fontWeight: "400",
          widthPercent: 34,
          heightPercent: 0.6,
          shapeType: "pill",
          opacity: 0.9,
          enabled: true,
        },
        {
          id: "el-role",
          kind: "text",
          type: "role",
          label: "Achievement / Award",
          text: "For Building & Presenting at {{event_title}}",
          xPercent: 52,
          yPercent: 63,
          fontSize: 22,
          fontFamily: "Inter, sans-serif",
          color: "#4f46e5",
          fontWeight: "700",
          enabled: true,
        },
        {
          id: "el-meta",
          kind: "text",
          type: "custom_text",
          label: "Description",
          text: "Presented for rapid prototyping, product engineering, and live demo excellence.",
          xPercent: 52,
          yPercent: 70,
          fontSize: 16,
          fontFamily: "Inter, sans-serif",
          color: "#475569",
          fontWeight: "500",
          enabled: true,
        },
        {
          id: "el-date",
          kind: "text",
          type: "date",
          label: "Issue Date",
          text: "{{issue_date}}",
          xPercent: 22,
          yPercent: 86,
          fontSize: 14,
          fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
          color: "#475569",
          fontWeight: "600",
          enabled: true,
        },
        {
          id: "el-qr",
          kind: "qr",
          type: "qr",
          label: "Verification QR Badge",
          text: "VERIFY: {{certificate_id}}",
          xPercent: 52,
          yPercent: 86,
          fontSize: 12,
          fontFamily: "monospace",
          color: "#6d28d9",
          fontWeight: "700",
          widthPercent: 22,
          heightPercent: 10,
          enabled: true,
        },
        {
          id: "el-signatures",
          kind: "text",
          type: "signatures",
          label: "Summit Directors",
          text: "Summit Chair  •  Lead Organizer",
          xPercent: 82,
          yPercent: 86,
          fontSize: 14,
          fontFamily: "Inter, sans-serif",
          color: "#312e81",
          fontWeight: "600",
          enabled: true,
        },
      ],
    },
  },
  {
    id: "terracotta_studio",
    name: "Designathon Warm Cream",
    tagline: "Editorial cream paper with terracotta geometric corners & warm ink",
    previewBg: "linear-gradient(135deg, #fffbeb 0%, #ffedd5 100%)",
    previewAccent: "#c2410c",
    config: {
      templateId: "terracotta_studio",
      backgroundDataUrl: "",
      backgroundColor: "#fffbeb",
      backgroundGradient: "linear-gradient(135deg, #fffdf7 0%, #fef3c7 55%, #ffedd5 100%)",
      borderStyle: "geometric_corners",
      borderColor: "#c2410c",
      accentColor: "#ea580c",
      width: CERT_CANVAS_WIDTH,
      height: CERT_CANVAS_HEIGHT,
      elements: [
        {
          id: "el-seal",
          kind: "badge",
          type: "seal",
          label: "Creative Ribbon",
          text: "",
          xPercent: 86,
          yPercent: 18,
          fontSize: 16,
          fontFamily: "Georgia, serif",
          color: "#c2410c",
          fontWeight: "700",
          widthPercent: 10,
          heightPercent: 14,
          badgeStyle: "star_ribbon",
          opacity: 1,
          enabled: true,
        },
        {
          id: "el-institution",
          kind: "text",
          type: "institution",
          label: "Design Studio / Host",
          text: "{{host_college}}",
          xPercent: 50,
          yPercent: 16,
          fontSize: 16,
          fontFamily: "Inter, sans-serif",
          color: "#c2410c",
          fontWeight: "700",
          letterSpacing: 3,
          textTransform: "uppercase",
          enabled: true,
        },
        {
          id: "el-title",
          kind: "text",
          type: "event",
          label: "Certificate Title",
          text: "Certificate of Merit",
          xPercent: 50,
          yPercent: 28,
          fontSize: 56,
          fontFamily: "Georgia, serif",
          color: "#292524",
          fontWeight: "700",
          enabled: true,
        },
        {
          id: "el-name",
          kind: "text",
          type: "name",
          label: "Participant Name",
          text: "{{participant_name}}",
          xPercent: 50,
          yPercent: 48,
          fontSize: 64,
          fontFamily: "'Brush Script MT', 'Segoe Script', cursive",
          color: "#7c2d12",
          fontWeight: "700",
          enabled: true,
        },
        {
          id: "el-divider",
          kind: "shape",
          type: "divider",
          label: "Terracotta Accent Bar",
          text: "",
          xPercent: 50,
          yPercent: 56,
          fontSize: 12,
          fontFamily: "Inter, sans-serif",
          color: "#ea580c",
          fontWeight: "400",
          widthPercent: 32,
          heightPercent: 0.5,
          shapeType: "pill",
          opacity: 0.85,
          enabled: true,
        },
        {
          id: "el-role",
          kind: "text",
          type: "role",
          label: "Achievement / Award",
          text: "Crafted Outstanding Experience for {{event_title}}",
          xPercent: 50,
          yPercent: 63,
          fontSize: 22,
          fontFamily: "Inter, sans-serif",
          color: "#c2410c",
          fontWeight: "700",
          enabled: true,
        },
        {
          id: "el-meta",
          kind: "text",
          type: "custom_text",
          label: "Citation Note",
          text: "Honored for visual storytelling, user empathy, and craft execution.",
          xPercent: 50,
          yPercent: 70,
          fontSize: 16,
          fontFamily: "Inter, sans-serif",
          color: "#57534e",
          fontWeight: "500",
          enabled: true,
        },
        {
          id: "el-date",
          kind: "text",
          type: "date",
          label: "Issue Date",
          text: "Issued {{issue_date}}",
          xPercent: 20,
          yPercent: 86,
          fontSize: 14,
          fontFamily: "Inter, sans-serif",
          color: "#78716c",
          fontWeight: "600",
          enabled: true,
        },
        {
          id: "el-qr",
          kind: "qr",
          type: "qr",
          label: "Verification QR Badge",
          text: "VERIFY: {{certificate_id}}",
          xPercent: 50,
          yPercent: 86,
          fontSize: 12,
          fontFamily: "monospace",
          color: "#c2410c",
          fontWeight: "700",
          widthPercent: 22,
          heightPercent: 10,
          enabled: true,
        },
        {
          id: "el-signatures",
          kind: "text",
          type: "signatures",
          label: "Creative Directors",
          text: "Creative Jury  •  Program Director",
          xPercent: 80,
          yPercent: 86,
          fontSize: 14,
          fontFamily: "Inter, sans-serif",
          color: "#292524",
          fontWeight: "600",
          enabled: true,
        },
      ],
    },
  },
  {
    id: "obsidian_gold",
    name: "Noir & 24K Gold",
    tagline: "Luxury black tie gala & winner credential framed in metallic gold",
    previewBg: "linear-gradient(135deg, #090d16 0%, #1c1917 100%)",
    previewAccent: "#f59e0b",
    config: {
      templateId: "obsidian_gold",
      backgroundDataUrl: "",
      backgroundColor: "#090d16",
      backgroundGradient: "radial-gradient(circle at 50% 25%, #27272a 0%, #090d16 68%, #020617 100%)",
      borderStyle: "classic_double",
      borderColor: "#f59e0b",
      accentColor: "#fbbf24",
      width: CERT_CANVAS_WIDTH,
      height: CERT_CANVAS_HEIGHT,
      elements: [
        {
          id: "el-seal",
          kind: "badge",
          type: "seal",
          label: "24K Gold Seal",
          text: "",
          xPercent: 86,
          yPercent: 18,
          fontSize: 16,
          fontFamily: "Georgia, serif",
          color: "#f59e0b",
          fontWeight: "700",
          widthPercent: 11,
          heightPercent: 15,
          badgeStyle: "gold_seal",
          opacity: 1,
          enabled: true,
        },
        {
          id: "el-institution",
          kind: "text",
          type: "institution",
          label: "Host Authority",
          text: "{{host_college}}",
          xPercent: 50,
          yPercent: 16,
          fontSize: 16,
          fontFamily: "Inter, sans-serif",
          color: "#fbbf24",
          fontWeight: "700",
          letterSpacing: 3,
          textTransform: "uppercase",
          enabled: true,
        },
        {
          id: "el-title",
          kind: "text",
          type: "event",
          label: "Certificate Title",
          text: "Certificate of Honor",
          xPercent: 50,
          yPercent: 28,
          fontSize: 54,
          fontFamily: "Georgia, serif",
          color: "#ffffff",
          fontWeight: "700",
          textShadow: true,
          enabled: true,
        },
        {
          id: "el-name",
          kind: "text",
          type: "name",
          label: "Participant Name",
          text: "{{participant_name}}",
          xPercent: 50,
          yPercent: 48,
          fontSize: 64,
          fontFamily: "Georgia, serif",
          color: "#fcd34d",
          fontWeight: "700",
          textShadow: true,
          enabled: true,
        },
        {
          id: "el-divider",
          kind: "shape",
          type: "divider",
          label: "Gold Divider",
          text: "",
          xPercent: 50,
          yPercent: 56,
          fontSize: 12,
          fontFamily: "Inter, sans-serif",
          color: "#f59e0b",
          fontWeight: "400",
          widthPercent: 42,
          heightPercent: 0.4,
          shapeType: "line",
          opacity: 0.9,
          enabled: true,
        },
        {
          id: "el-role",
          kind: "text",
          type: "role",
          label: "Achievement / Award",
          text: "Presented for Excellence in {{event_title}}",
          xPercent: 50,
          yPercent: 63,
          fontSize: 22,
          fontFamily: "Inter, sans-serif",
          color: "#fde68a",
          fontWeight: "700",
          enabled: true,
        },
        {
          id: "el-meta",
          kind: "text",
          type: "custom_text",
          label: "Citation Note",
          text: "In recognition of dedication, creativity & active contribution during the event.",
          xPercent: 50,
          yPercent: 70,
          fontSize: 16,
          fontFamily: "Inter, sans-serif",
          color: "#a1a1aa",
          fontWeight: "500",
          enabled: true,
        },
        {
          id: "el-date",
          kind: "text",
          type: "date",
          label: "Issue Date",
          text: "Issued {{issue_date}}",
          xPercent: 20,
          yPercent: 86,
          fontSize: 14,
          fontFamily: "monospace",
          color: "#a1a1aa",
          fontWeight: "600",
          enabled: true,
        },
        {
          id: "el-qr",
          kind: "qr",
          type: "qr",
          label: "Verification QR Badge",
          text: "VERIFY: {{certificate_id}}",
          xPercent: 50,
          yPercent: 86,
          fontSize: 12,
          fontFamily: "monospace",
          color: "#f59e0b",
          fontWeight: "700",
          widthPercent: 22,
          heightPercent: 10,
          enabled: true,
        },
        {
          id: "el-signatures",
          kind: "text",
          type: "signatures",
          label: "Faculty Signatures",
          text: "Chief Judge  •  Faculty Convener",
          xPercent: 80,
          yPercent: 86,
          fontSize: 14,
          fontFamily: "Inter, sans-serif",
          color: "#e4e4e7",
          fontWeight: "600",
          enabled: true,
        },
      ],
    },
  },
];

/**
 * Curated Canva-style "Styles" Themes (Color Palettes + Font Pairings).
 * Applying a theme recolors & re-pairs typography cleanly while keeping user-edited copy, logos, and positions.
 */
export interface CertificateThemePreset {
  id: string;
  name: string;
  tagline: string;
  swatches: [string, string, string, string];
  backgroundColor: string;
  backgroundGradient: string;
  borderColor: string;
  accentColor: string;
  headingColor: string;
  nameColor: string;
  mutedColor: string;
  headingFont: string;
  nameFont: string;
  bodyFont: string;
  recommendedBorderStyle?: CertificateBorderStyle;
}

export const CERTIFICATE_THEMES: CertificateThemePreset[] = [
  {
    id: "festra_cobalt",
    name: "Feztra Cobalt",
    tagline: "Crisp blue editorial + high-impact display title",
    swatches: ["#ffffff", "#2563eb", "#0f172a", "#1e3a8a"],
    backgroundColor: "#ffffff",
    backgroundGradient: "linear-gradient(135deg, #ffffff 0%, #f8fafc 55%, #eff6ff 100%)",
    borderColor: "#2563eb",
    accentColor: "#2563eb",
    headingColor: "#0f172a",
    nameColor: "#1e3a8a",
    mutedColor: "#475569",
    headingFont: "'Festra Certificate', 'Lilita One', sans-serif",
    nameFont: "Georgia, serif",
    bodyFont: "Inter, sans-serif",
    recommendedBorderStyle: "modern_accent",
  },
  {
    id: "midnight_gold",
    name: "Midnight & Gold",
    tagline: "Deep obsidian radial glow with metallic gold accents",
    swatches: ["#090d16", "#f59e0b", "#fcd34d", "#a1a1aa"],
    backgroundColor: "#090d16",
    backgroundGradient: "radial-gradient(circle at 50% 28%, #27272a 0%, #090d16 68%, #020617 100%)",
    borderColor: "#f59e0b",
    accentColor: "#fbbf24",
    headingColor: "#ffffff",
    nameColor: "#fcd34d",
    mutedColor: "#cbd5e1",
    headingFont: "Georgia, serif",
    nameFont: "Georgia, serif",
    bodyFont: "Inter, sans-serif",
    recommendedBorderStyle: "classic_double",
  },
  {
    id: "royal_crimson",
    name: "Academic Crimson",
    tagline: "Warm ivory parchment paired with university burgundy",
    swatches: ["#fffaf8", "#991b1b", "#450a0a", "#b45309"],
    backgroundColor: "#fffaf8",
    backgroundGradient: "linear-gradient(135deg, #fffaf8 0%, #fef2f2 60%, #fde8e8 100%)",
    borderColor: "#991b1b",
    accentColor: "#b45309",
    headingColor: "#450a0a",
    nameColor: "#1c1917",
    mutedColor: "#57534e",
    headingFont: "'Times New Roman', Times, serif",
    nameFont: "Georgia, serif",
    bodyFont: "Georgia, serif",
    recommendedBorderStyle: "ornate_corners",
  },
  {
    id: "emerald_sage",
    name: "Botanical Sage",
    tagline: "Calm sage mint paper with forest emerald framing",
    swatches: ["#f4fbf7", "#047857", "#064e3b", "#475569"],
    backgroundColor: "#f4fbf7",
    backgroundGradient: "linear-gradient(135deg, #f4fbf7 0%, #ecfdf5 60%, #d1fae5 100%)",
    borderColor: "#047857",
    accentColor: "#059669",
    headingColor: "#064e3b",
    nameColor: "#065f46",
    mutedColor: "#334155",
    headingFont: "Georgia, serif",
    nameFont: "Georgia, serif",
    bodyFont: "Inter, sans-serif",
    recommendedBorderStyle: "ornate_corners",
  },
  {
    id: "lavender_summit",
    name: "Summit Violet",
    tagline: "Modern product summit gradient with indigo ink",
    swatches: ["#faf5ff", "#6d28d9", "#1e1b4b", "#4f46e5"],
    backgroundColor: "#faf5ff",
    backgroundGradient: "linear-gradient(135deg, #ffffff 0%, #f5f3ff 65%, #e0e7ff 100%)",
    borderColor: "#6d28d9",
    accentColor: "#4f46e5",
    headingColor: "#1e1b4b",
    nameColor: "#312e81",
    mutedColor: "#475569",
    headingFont: "Inter, sans-serif",
    nameFont: "Inter, sans-serif",
    bodyFont: "Inter, sans-serif",
    recommendedBorderStyle: "ribbon_sidebar",
  },
  {
    id: "warm_terracotta",
    name: "Studio Terracotta",
    tagline: "Warm cream editorial paper with burnt terracotta contrast",
    swatches: ["#fffbeb", "#c2410c", "#292524", "#ea580c"],
    backgroundColor: "#fffbeb",
    backgroundGradient: "linear-gradient(135deg, #fffdf7 0%, #fef3c7 55%, #ffedd5 100%)",
    borderColor: "#c2410c",
    accentColor: "#ea580c",
    headingColor: "#292524",
    nameColor: "#7c2d12",
    mutedColor: "#57534e",
    headingFont: "Georgia, serif",
    nameFont: "'Brush Script MT', 'Segoe Script', cursive",
    bodyFont: "Inter, sans-serif",
    recommendedBorderStyle: "geometric_corners",
  },
  {
    id: "swiss_noir",
    name: "Swiss Monochrome",
    tagline: "Architectural white & slate grid with sharp obsidian contrast",
    swatches: ["#ffffff", "#0f172a", "#334155", "#64748b"],
    backgroundColor: "#ffffff",
    backgroundGradient: "linear-gradient(135deg, #ffffff 0%, #f8fafc 70%, #e2e8f0 100%)",
    borderColor: "#0f172a",
    accentColor: "#334155",
    headingColor: "#0f172a",
    nameColor: "#0f172a",
    mutedColor: "#475569",
    headingFont: "Inter, sans-serif",
    nameFont: "Inter, sans-serif",
    bodyFont: "ui-monospace, SFMono-Regular, Menlo, monospace",
    recommendedBorderStyle: "minimal_line",
  },
  {
    id: "ocean_teal",
    name: "Oceanic Teal",
    tagline: "Deep midnight cyan backdrop paired with luminous mint teal",
    swatches: ["#042f2e", "#2dd4bf", "#f0fdfa", "#99f6e4"],
    backgroundColor: "#042f2e",
    backgroundGradient: "radial-gradient(circle at 25% 25%, #115e59 0%, #042f2e 60%, #020617 100%)",
    borderColor: "#2dd4bf",
    accentColor: "#2dd4bf",
    headingColor: "#f0fdfa",
    nameColor: "#99f6e4",
    mutedColor: "#ccfbf1",
    headingFont: "Inter, sans-serif",
    nameFont: "Georgia, serif",
    bodyFont: "Inter, sans-serif",
    recommendedBorderStyle: "modern_accent",
  },
];

export function applyCertificateTheme(
  config: CertificateConfig,
  theme: CertificateThemePreset,
  options?: { keepBackgroundImage?: boolean; applyBorderStyle?: boolean }
): CertificateConfig {
  return {
    ...config,
    backgroundDataUrl: options?.keepBackgroundImage ? config.backgroundDataUrl : "",
    backgroundColor: theme.backgroundColor,
    backgroundGradient: theme.backgroundGradient,
    borderColor: theme.borderColor,
    accentColor: theme.accentColor,
    borderStyle:
      options?.applyBorderStyle && theme.recommendedBorderStyle
        ? theme.recommendedBorderStyle
        : config.borderStyle,
    elements: config.elements.map((el) => {
      const kind = getElementKind(el);
      if (kind === "image") return { ...el };
      if (kind === "badge" || kind === "shape" || kind === "qr") {
        return { ...el, color: theme.accentColor };
      }
      if (el.type === "event") {
        return { ...el, color: theme.headingColor, fontFamily: theme.headingFont };
      }
      if (el.type === "name") {
        return { ...el, color: theme.nameColor, fontFamily: theme.nameFont };
      }
      if (el.type === "institution" || el.type === "role") {
        return { ...el, color: theme.accentColor, fontFamily: theme.bodyFont };
      }
      return { ...el, color: theme.mutedColor, fontFamily: theme.bodyFont };
    }),
  };
}

function escapeXml(unsafe: string): string {
  return unsafe
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function parseCssGradientToSvgDefs(
  gradient: string,
  id: string
): { defs: string; fill: string } | null {
  const trimmed = gradient.trim();
  const stopRegex = /(#[0-9a-fA-F]{3,8}|rgba?\([^)]+\))\s*(\d+(?:\.\d+)?%)?/g;

  if (/^linear-gradient\(/i.test(trimmed)) {
    const inner = trimmed.slice(trimmed.indexOf("(") + 1, trimmed.lastIndexOf(")"));
    const angleMatch = inner.match(/^(\d+(?:\.\d+)?)deg\s*,/i);
    const angleDeg = angleMatch ? Number(angleMatch[1]) : 135;
    const rad = ((angleDeg - 90) * Math.PI) / 180;
    const x1 = (50 - Math.cos(rad) * 50).toFixed(1);
    const y1 = (50 - Math.sin(rad) * 50).toFixed(1);
    const x2 = (50 + Math.cos(rad) * 50).toFixed(1);
    const y2 = (50 + Math.sin(rad) * 50).toFixed(1);

    const stopsRaw = angleMatch ? inner.slice(angleMatch[0].length) : inner;
    const matches = Array.from(stopsRaw.matchAll(stopRegex));
    if (matches.length < 2) return null;

    const stopsXml = matches
      .map((m, idx) => {
        const offset = m[2] || `${Math.round((idx / (matches.length - 1)) * 100)}%`;
        return `<stop offset="${offset}" stop-color="${escapeXml(m[1])}"/>`;
      })
      .join("");

    return {
      defs: `<defs><linearGradient id="${id}" x1="${x1}%" y1="${y1}%" x2="${x2}%" y2="${y2}%">${stopsXml}</linearGradient></defs>`,
      fill: `url(#${id})`,
    };
  }

  if (/^radial-gradient\(/i.test(trimmed)) {
    const inner = trimmed.slice(trimmed.indexOf("(") + 1, trimmed.lastIndexOf(")"));
    const posMatch = inner.match(/at\s+(\d+(?:\.\d+)?)%\s+(\d+(?:\.\d+)?)%/i);
    const cx = posMatch ? posMatch[1] : "50";
    const cy = posMatch ? posMatch[2] : "50";
    const commaIdx = inner.indexOf(",");
    const stopsRaw = commaIdx >= 0 ? inner.slice(commaIdx + 1) : inner;
    const matches = Array.from(stopsRaw.matchAll(stopRegex));
    if (matches.length < 2) return null;

    const stopsXml = matches
      .map((m, idx) => {
        const offset = m[2] || `${Math.round((idx / (matches.length - 1)) * 100)}%`;
        return `<stop offset="${offset}" stop-color="${escapeXml(m[1])}"/>`;
      })
      .join("");

    return {
      defs: `<defs><radialGradient id="${id}" cx="${cx}%" cy="${cy}%" r="75%">${stopsXml}</radialGradient></defs>`,
      fill: `url(#${id})`,
    };
  }

  return null;
}

function buildSvgBackgroundAndExtendedBorderMarkup(
  config: CertificateConfig,
  W: number,
  H: number,
  bgColor: string,
  borderStyle: string,
  borderColor: string
): string {
  let baseLayer = "";
  if (config.backgroundDataUrl) {
    baseLayer = `<image href="${config.backgroundDataUrl}" x="0" y="0" width="${W}" height="${H}" preserveAspectRatio="xMidYMid slice"/>`;
  } else if (config.backgroundGradient) {
    const parsed = parseCssGradientToSvgDefs(config.backgroundGradient, "cert-bg-grad");
    if (parsed) {
      baseLayer = `${parsed.defs}<rect width="${W}" height="${H}" fill="${parsed.fill}"/>`;
    } else {
      baseLayer = `<rect width="${W}" height="${H}" fill="${bgColor}"/>`;
    }
  } else {
    baseLayer = `<rect width="${W}" height="${H}" fill="${bgColor}"/>`;
  }

  let extendedBorder = "";
  if (borderStyle === "ribbon_sidebar") {
    extendedBorder = `
      <rect x="0" y="0" width="40" height="${H}" fill="${borderColor}"/>
      <rect x="40" y="0" width="8" height="${H}" fill="${borderColor}" fill-opacity="0.28"/>
      <rect x="64" y="28" width="${W - 92}" height="${H - 56}" fill="none" stroke="${borderColor}" stroke-width="1.5" stroke-opacity="0.32"/>
    `;
  } else if (borderStyle === "geometric_corners") {
    extendedBorder = `
      <rect x="28" y="28" width="${W - 56}" height="${H - 56}" fill="none" stroke="${borderColor}" stroke-width="2" stroke-opacity="0.35"/>
      <polygon points="0,0 130,0 0,130" fill="${borderColor}" fill-opacity="0.88"/>
      <polygon points="0,0 78,0 0,78" fill="${borderColor}"/>
      <polygon points="${W},${H} ${W - 130},${H} ${W},${H - 130}" fill="${borderColor}" fill-opacity="0.88"/>
      <polygon points="${W},${H} ${W - 78},${H} ${W},${H - 78}" fill="${borderColor}"/>
    `;
  }

  return `${baseLayer}${extendedBorder}`;
}

/**
 * Generates a self-contained 1200x850 Vector SVG string for any certificate + recipient.
 * Includes uploaded college logos/images, vector badges, borders, auto-scaled typography, and QR stamp.
 */
export function renderCertificateToSvg(
  config: CertificateConfig,
  recipient: CertificateRecipient | null | undefined,
  eventTitle: string
): string {
  const W = config.width || CERT_CANVAS_WIDTH;
  const H = config.height || CERT_CANVAS_HEIGHT;
  const bgColor = config.backgroundColor || "#ffffff";
  const borderColor = config.borderColor || "#2563eb";
  const borderStyle = config.borderStyle || "modern_accent";

  // Frame SVG markup
  let borderMarkup = "";
  if (borderStyle === "classic_double") {
    borderMarkup = `
      <rect x="28" y="28" width="${W - 56}" height="${H - 56}" fill="none" stroke="${borderColor}" stroke-width="5"/>
      <rect x="42" y="42" width="${W - 84}" height="${H - 84}" fill="none" stroke="${borderColor}" stroke-width="1.5" stroke-opacity="0.7"/>
    `;
  } else if (borderStyle === "modern_accent") {
    borderMarkup = `
      <rect x="0" y="0" width="${W}" height="14" fill="${borderColor}"/>
      <rect x="0" y="${H - 14}" width="${W}" height="14" fill="${borderColor}"/>
      <rect x="28" y="32" width="${W - 56}" height="${H - 64}" rx="16" fill="none" stroke="${borderColor}" stroke-width="2" stroke-opacity="0.28"/>
    `;
  } else if (borderStyle === "ornate_corners") {
    borderMarkup = `
      <rect x="30" y="30" width="${W - 60}" height="${H - 60}" fill="none" stroke="${borderColor}" stroke-width="2" stroke-opacity="0.4"/>
      <path d="M22 92 L22 22 L92 22" fill="none" stroke="${borderColor}" stroke-width="6"/>
      <path d="M${W - 92} 22 L${W - 22} 22 L${W - 22} 92" fill="none" stroke="${borderColor}" stroke-width="6"/>
      <path d="M22 ${H - 92} L22 ${H - 22} L92 ${H - 22}" fill="none" stroke="${borderColor}" stroke-width="6"/>
      <path d="M${W - 92} ${H - 22} L${W - 22} ${H - 22} L${W - 22} ${H - 92}" fill="none" stroke="${borderColor}" stroke-width="6"/>
    `;
  } else if (borderStyle === "minimal_line") {
    borderMarkup = `
      <rect x="36" y="36" width="${W - 72}" height="${H - 72}" fill="none" stroke="${borderColor}" stroke-width="2"/>
    `;
  }

  const bgMarkup = buildSvgBackgroundAndExtendedBorderMarkup(
    config,
    W,
    H,
    bgColor,
    borderStyle,
    borderColor
  );

  const elementsMarkup = config.elements
    .filter((el) => el.enabled)
    .map((el) => {
      const cx = (el.xPercent / 100) * W;
      const cy = (el.yPercent / 100) * H;
      const kind = getElementKind(el);
      const opacity = el.opacity ?? 1;
      const rotation = el.rotation || 0;
      const transformAttr = rotation ? ` transform="rotate(${rotation} ${cx} ${cy})"` : "";

      if (kind === "image" && el.imageDataUrl) {
        const iw = ((el.widthPercent || 12) / 100) * W;
        const ih = ((el.heightPercent || 14) / 100) * H;
        const x = cx - iw / 2;
        const y = cy - ih / 2;
        const clipId = `clip-${el.id.replace(/[^a-zA-Z0-9]/g, "")}`;
        const rx = el.borderRadius && el.borderRadius >= 90 ? Math.min(iw, ih) / 2 : el.borderRadius || 0;
        return `
          <defs><clipPath id="${clipId}"><rect x="${x}" y="${y}" width="${iw}" height="${ih}" rx="${rx}"/></clipPath></defs>
          <image href="${el.imageDataUrl}" x="${x}" y="${y}" width="${iw}" height="${ih}" preserveAspectRatio="xMidYMid meet" clip-path="url(#${clipId})" opacity="${opacity}"${transformAttr}/>
        `;
      }

      if (kind === "shape") {
        const sw = ((el.widthPercent || 35) / 100) * W;
        const sh = Math.max(2, ((el.heightPercent || 0.4) / 100) * H);
        const rx = el.shapeType === "pill" ? sh / 2 : el.borderRadius || 2;
        return `<rect x="${cx - sw / 2}" y="${cy - sh / 2}" width="${sw}" height="${sh}" rx="${rx}" fill="${el.color}" opacity="${opacity}"${transformAttr}/>`;
      }

      if (kind === "badge") {
        const bw = ((el.widthPercent || 10) / 100) * W;
        const bh = ((el.heightPercent || 14) / 100) * H;
        return `<g opacity="${opacity}"${transformAttr}><svg x="${cx - bw / 2}" y="${cy - bh / 2}" width="${bw}" height="${bh}" viewBox="0 0 120 120">${badgeMarkup(el.badgeStyle, el.color)}</svg></g>`;
      }

      if (kind === "qr") {
        const label = resolveElementText(el, recipient, eventTitle);
        const verifyUrl = buildCertificateVerifyUrl(recipient?.certificateCode || label);
        const { size: qrSize, pathData: qrPath } = buildQrSvgPaths(verifyUrl);
        // Certificate numbers differ in length, and the box grows with them.
        const bw = Math.max(200, 58 + label.length * 6.7 + 14);
        const bh = 56;
        const boxX = cx - bw / 2 + 10;
        const boxY = cy - 19;
        const qrBoxSize = 38;
        const scale = qrBoxSize / (qrSize + 2);
        return `
          <g opacity="${opacity}"${transformAttr}>
            <rect x="${cx - bw / 2}" y="${cy - bh / 2}" width="${bw}" height="${bh}" rx="10" fill="#ffffff" fill-opacity="0.95" stroke="${el.color || "#2563eb"}" stroke-width="1.5"/>
            <g transform="translate(${boxX + scale}, ${boxY + scale}) scale(${scale})">
              <rect x="-1" y="-1" width="${qrSize + 2}" height="${qrSize + 2}" fill="#ffffff"/>
              <path d="${qrPath}" fill="#0f172a"/>
            </g>
            <text x="${cx - bw / 2 + 58}" y="${cy - 2}" font-family="monospace" font-size="11" font-weight="700" fill="${el.color || "#1e3a8a"}">${escapeXml(label)}</text>
            <text x="${cx - bw / 2 + 58}" y="${cy + 13}" font-family="Inter, sans-serif" font-size="9" fill="#64748b">CHECK IT ON FEZTRA</text>
          </g>
        `;
      }

      // Text element
      const resolved = resolveElementText(el, recipient, eventTitle);
      const displayText =
        el.textTransform === "uppercase"
          ? resolved.toUpperCase()
          : resolved;
      if (!displayText.trim()) return "";
      const computedSize = fitFontSize(el, displayText, config);
      const anchor =
        el.textAlign === "left" ? "start" : el.textAlign === "right" ? "end" : "middle";

      const pillBg = el.backgroundPillColor
        ? (() => {
            const estW = Math.max(computedSize * 3, displayText.length * computedSize * 0.56 + 40);
            const pillH = computedSize * 1.65;
            const rxPos = anchor === "middle" ? cx - estW / 2 : anchor === "end" ? cx - estW : cx - 16;
            return `<rect x="${rxPos}" y="${cy - pillH / 2}" width="${estW}" height="${pillH}" rx="${Math.round(pillH / 2)}" fill="${escapeXml(el.backgroundPillColor)}" opacity="${opacity}"${transformAttr}/>`;
          })()
        : "";
      const shadowText = el.textShadow
        ? `<text x="${cx + 2}" y="${cy + 3}" font-family="${escapeXml(el.fontFamily)}" font-size="${computedSize}" font-weight="${el.fontWeight}" font-style="${el.fontStyle || "normal"}" letter-spacing="${el.letterSpacing || 0}" fill="#020617" opacity="${(opacity * 0.32).toFixed(2)}" text-anchor="${anchor}" dominant-baseline="middle"${transformAttr}>${escapeXml(displayText)}</text>`
        : "";
      return `${pillBg}${shadowText}<text x="${cx}" y="${cy}" font-family="${escapeXml(el.fontFamily)}" font-size="${computedSize}" font-weight="${el.fontWeight}" font-style="${el.fontStyle || "normal"}" letter-spacing="${el.letterSpacing || 0}" fill="${el.color}" opacity="${opacity}" text-anchor="${anchor}" dominant-baseline="middle"${transformAttr}>${escapeXml(displayText)}</text>`;
    })
    .join("\n  ");

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
  ${bgMarkup}
  ${borderMarkup}
  ${elementsMarkup}
</svg>`.trim();
}

const DISPLAY_FONT = /Festra Certificate/;
let displayFont: Promise<string> | null = null;

/** A picture cannot use the fonts of the page, so the display font travels inside the file. */
export async function withDisplayFont(svg: string): Promise<string> {
  if (!DISPLAY_FONT.test(svg)) return svg;
  displayFont ??= fetch("/fonts/lilita-one.woff2")
    .then((res) => (res.ok ? res.arrayBuffer() : Promise.reject(new Error("font"))))
    .then((buffer) => btoa(Array.from(new Uint8Array(buffer), (b) => String.fromCharCode(b)).join("")));
  try {
    const face = `<style>@font-face{font-family:'Festra Certificate';src:url(data:font/woff2;base64,${await displayFont}) format('woff2');font-weight:100 900}</style>`;
    return svg.replace(/^<svg[^>]*>/, (open) => open + face);
  } catch {
    // Without a connection the certificate still comes out, in another font.
    displayFont = null;
    return svg;
  }
}

/**
 * Converts a Certificate SVG string into a crisp High-Res PNG data URL in the browser.
 */
export async function renderCertificateToPngDataUrl(
  config: CertificateConfig,
  recipient: CertificateRecipient | null | undefined,
  eventTitle: string,
  scale: number = 2,
  type: "image/png" | "image/jpeg" = "image/png"
): Promise<string> {
  const svgString = await withDisplayFont(renderCertificateToSvg(config, recipient, eventTitle));
  const W = (config.width || CERT_CANVAS_WIDTH) * scale;
  const H = (config.height || CERT_CANVAS_HEIGHT) * scale;

  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    const svgBlob = new Blob([svgString], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(svgBlob);

    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = W;
      canvas.height = H;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        URL.revokeObjectURL(url);
        reject(new Error("Canvas context unavailable"));
        return;
      }
      // JPEG has no transparency, and black would show through.
      if (type === "image/jpeg") {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, W, H);
      }
      ctx.drawImage(img, 0, 0, W, H);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL(type, 0.92));
    };

    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Failed to render SVG to PNG"));
    };

    img.src = url;
  });
}
