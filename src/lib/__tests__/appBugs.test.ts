import { describe, expect, it } from "vitest";
import {
  buildWinnerRecipientsFromLeaderboard,
  buildWinnerTemplateFromBase,
  CERTIFICATE_TEMPLATES,
  generateLinkedInCertificateUrl,
  renderCertificateToSvg,
  resolveElementText,
  withHostCollege,
  withoutMadeUpDetails,
} from "../certificate";
import { csvCell } from "../csv";
import { canJudgeAccessTeam } from "../judgingAccess";
import { normalizeJudgeScores } from "../normalization";
import { buildEventStandings } from "../standings";
import type { CertificateConfig, Event, JudgeScore, OrganizerAccount, RegisteredTeam } from "@/types";

const event = { id: "e1", title: "Hack" } as Event;
const team = (id: string, collegeName = "Lakeview College") =>
  ({
    id,
    eventId: "e1",
    teamName: id,
    leaderName: id,
    leaderEmail: `${id}@example.com`,
    collegeName,
    members: [{ id: `${id}-1`, name: id, email: "", college: collegeName, role: "lead", present: true }],
  }) as unknown as RegisteredTeam;
const score = (teamId: string, judgeName: string, totalRaw: number) =>
  ({ id: `${teamId}-${judgeName}`, eventId: "e1", teamId, teamName: teamId, judgeName, scores: {}, totalRaw, evaluatedAt: "" }) as JudgeScore;
const standings = (judgeScores: JudgeScore[], teams: RegisteredTeam[]) =>
  buildEventStandings("e1", { teams, submissions: [], judgeScores });
const configOf = (index: number) => ({ ...CERTIFICATE_TEMPLATES[index].config, eventId: "e1" }) as CertificateConfig;

describe("certificates", () => {
  it.each(CERTIFICATE_TEMPLATES.map((t, i) => [t.name, i] as const))("%s names only the organiser's college", (_name, i) => {
    const institution = configOf(i).elements.filter((e) => e.type === "institution");
    expect(institution.map((e) => e.text)).toEqual(institution.map(() => "{{host_college}}"));
    const people = configOf(i).elements.map((e) => e.text).join(" ");
    expect(people).not.toMatch(/\b(Dr|Prof)\. /);

    const [winner] = buildWinnerRecipientsFromLeaderboard([team("a")], standings([score("a", "J", 90)], [team("a")]), [], event);
    const svg = renderCertificateToSvg(withHostCollege(configOf(i), "Riverbend College"), winner, "Hack");
    expect(svg.toLowerCase()).toContain("riverbend college");
    expect(svg).not.toContain("{{");
  });

  it("leaves the college line out while the organiser has none", () => {
    const line = withHostCollege(configOf(0), "").elements.find((e) => e.type === "institution");
    expect(line?.enabled).toBe(false);
  });

  it("keeps a college that the organiser typed", () => {
    const own = configOf(0);
    own.elements = own.elements.map((e) => (e.type === "institution" ? { ...e, text: "My own college" } : e));
    expect(withoutMadeUpDetails(own).elements.find((e) => e.type === "institution")?.text).toBe("My own college");
  });

  it("keeps the college name and the seal clear of the winner title", () => {
    CERTIFICATE_TEMPLATES.forEach((_, i) => {
      const { elements } = buildWinnerTemplateFromBase(configOf(i));
      const title = elements.find((e) => e.id === "win-title")!;
      const college = elements.find((e) => e.type === "institution")!;
      const seal = elements.find((e) => e.id === "win-gold-seal")!;
      expect(title.yPercent - college.yPercent).toBeGreaterThanOrEqual(6);
      expect(seal.yPercent + seal.heightPercent! / 2).toBeLessThan(title.yPercent);
    });
  });

  it("makes certificates for every squad that shares a place, without an invented project", () => {
    const teams = ["a", "b", "c", "d"].map((id) => team(id));
    const rows = standings([score("a", "J", 90), score("b", "J", 80), score("c", "J", 70), score("d", "J", 70)], teams);
    const winners = buildWinnerRecipientsFromLeaderboard(teams, rows, [], event, 3);
    expect(winners.map((w) => w.teamName).sort()).toEqual(["a", "b", "c", "d"]);
    const project = resolveElementText({ text: "Project: {{project_title}}" } as never, winners[0], "Hack");
    expect(project).toBe("");
  });

  it("gives LinkedIn the month from the certificate", () => {
    const url = generateLinkedInCertificateUrl({ issueDate: "March 5, 2026", certificateCode: "X", title: "T" } as never);
    expect(url).toContain("issueYear=2026");
    expect(url).toContain("issueMonth=3");
  });
});

describe("scores", () => {
  it("leaves the marks of a single judge as they were given", () => {
    const rows = standings([score("a", "J", 93.25), score("b", "J", 80)], [team("a"), team("b")]);
    expect(rows.map((r) => r.normalized)).toEqual([93.25, 80]);
    expect(rows.map((r) => r.avgRaw)).toEqual([93.25, 80]);
  });

  it("still evens out a strict and a lenient judge", () => {
    const made = (judgeId: string, teamId: string, totalWeightedScore: number) => ({ id: judgeId + teamId, judgeId, judgeName: judgeId, teamId, teamName: teamId, scores: {}, totalWeightedScore, evaluatedAt: "" });
    const even = normalizeJudgeScores([made("strict", "a", 60), made("strict", "b", 40), made("lenient", "a", 95), made("lenient", "b", 85)]);
    const of = (id: string) => even.find((e) => e.id === id)?.normalizedZScore;
    expect(of("stricta")).toBe(of("lenienta"));
    expect(of("strictb")).toBe(of("lenientb"));
  });
});

describe("other fixes", () => {
  it("checks a judge's college only while the organiser wants it", () => {
    const user = { id: "v1", accountRole: "volunteer", volunteerRole: "judge", assignedPermissions: ["judging"], institution: "Lakeview College" } as OrganizerAccount;
    const ask = (isCollegeChecked: boolean) => canJudgeAccessTeam({ user, eventId: "e1", team: team("a"), assignments: [], isCollegeChecked }).allowed;
    expect(ask(true)).toBe(false);
    expect(ask(false)).toBe(true);
  });

  it("does not let a spreadsheet run a name as a formula", () => {
    expect(csvCell("=1+1")).not.toMatch(/^"?=/);
    expect(csvCell('a "b", c')).toBe('"a ""b"", c"');
  });
});
