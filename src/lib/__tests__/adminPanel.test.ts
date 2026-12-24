import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as actionPost } from "@/app/api/admin/action/route";
import { POST as exportPost } from "@/app/api/admin/export/route";
import { GET as overviewGet } from "@/app/api/admin/overview/route";
import { GET as recordGet } from "@/app/api/admin/record/route";
import { GET as settingsGet } from "@/app/api/admin/settings/route";
import { GET as tableGet } from "@/app/api/admin/table/route";
import { GET as cronGet } from "@/app/api/cron/daily/route";
import { callAccounts, setAccountsDb } from "../accountsDb";
import { openAccountsDbFor, startLocalPostgres } from "../localAccountsDb";
import { findMismatches } from "../paymentRecords";
import { registerServerOrganizer, getServerWorkspace, resetServerWorkspace, runWorkspaceTransaction, saveState } from "../serverStore";
import { runDailyJobsIfDue } from "../daily";
import { resetRateLimits } from "../security";
import { toCsv } from "../admin/table";
import { apiRequest, cookieFor, load, makeEvent, makeOrganizer, makeTeam, send } from "./support/api";

const ADMIN = "boss@gmail.com";
const HELPER = "helper@gmail.com";
let pg: Awaited<ReturnType<typeof startLocalPostgres>>;
let admin = "";
let helper = "";
type Route = (request: Request) => Promise<Response>;

const get = async (route: Route, query: string, cookie = admin) => {
  const res = await route(apiRequest(`/api/admin/x?${query}`, undefined, cookie));
  return { status: res.status, data: await res.json() };
};
const table = async (name: string, query = "", cookie = admin) => (await get(tableGet, `name=${name}&${query}`, cookie)).data.table;
const act = async (name: string, target: string, values: Record<string, string> = {}, cookie = admin) => {
  const res = await actionPost(apiRequest("/api/admin/action", { name, target, values }, cookie));
  return { status: res.status, data: await res.json() };
};
const age = () => pg.exec("update app.sessions set confirmed_at = now() - interval '11 minutes', second_step_at = now() - interval '11 minutes'");
const audit = async () => (await callAccounts<{ rows: Array<{ action: string; recordId: string; before: object; after: object; actor: string }> }>("app_audit_page", {
  p_search: "", p_action: "", p_record_type: "", p_record_id: "", p_from: null, p_to: null, p_down: true, p_offset: 0, p_limit: 50,
})).rows;
const edit = (change: (s: ReturnType<typeof getServerWorkspace>) => Partial<ReturnType<typeof getServerWorkspace>>) =>
  runWorkspaceTransaction(() => {
    const state = getServerWorkspace();
    saveState({ ...state, ...change(state) });
  });
const teamOf = (id: string) => getServerWorkspace().teams.find((t) => t.id === id)!;

describe("The admin panel's pages and actions", () => {
  let owner: Awaited<ReturnType<typeof makeOrganizer>>;

  beforeAll(async () => {
    pg = await startLocalPostgres();
    setAccountsDb(await openAccountsDbFor(pg));
  });
  beforeEach(async () => {
    resetServerWorkspace();
    await pg.exec(`reset role;
      truncate app.users, app.user_roles, app.sessions, app.second_steps, app.recovery_codes, app.rate_limits,
        app.staff_notes, app.alerts, app.settings, app.webhook_events, app.backups, app.security_events;
      alter table app.audit_log disable trigger user; delete from app.audit_log; alter table app.audit_log enable trigger user;
      set role service_role`);
    await callAccounts("app_first_admin", { p_email: ADMIN });
    admin = await cookieFor("staff", { id: "", email: ADMIN });
    const { rows } = await pg.query<{ id: string }>("select id from app.users where email = $1", [ADMIN]);
    await callAccounts("app_staff_role_set", { p_actor: rows[0].id, p_email: HELPER, p_role: "support", p_ip: "", p_device: "" });
    helper = await cookieFor("staff", { id: "", email: HELPER });
    await pg.exec("update app.sessions set second_step_at = now(), confirmed_at = now()");
    owner = await makeOrganizer("owner@nitt.edu");
    await send({ action: "upsertEvent", event: makeEvent("e1", { title: "Robo Race" }) }, owner.cookie);
    await send({ action: "registerTeam", team: makeTeam("t1", "e1") });
  });

  it("lets support help, but not see money or logs, refund, suspend or export", async () => {
    for (const name of ["users", "organizers", "events", "registrations", "submissions", "certificates", "messages"]) {
      expect((await get(tableGet, `name=${name}`, helper)).status).toBe(200);
    }
    for (const name of ["payments", "refunds", "coupons", "mismatches", "webhooks", "judging", "audit", "security", "alerts", "backups", "report-events", "report-days"]) {
      expect((await get(tableGet, `name=${name}`, helper)).status).toBe(403);
      expect((await get(tableGet, `name=${name}`)).status).toBe(200);
    }
    expect((await get(recordGet, "area=payments&id=t1", helper)).status).toBe(403);
    expect((await get(settingsGet, "", helper)).status).toBe(403);
    for (const name of ["payment.refund", "user.suspend", "event.archive", "organizer.approve", "registration.cancel", "certificate.revoke", "settings.set", "event.results", "alert.set"]) {
      expect((await act(name, "t1", { reason: "x" }, helper)).status).toBe(403);
    }
    expect((await exportPost(apiRequest("/api/admin/export", { name: "events" }, helper))).status).toBe(403);
    const figures = (await get(overviewGet, "", helper)).data.overview.figures.map((f: { label: string }) => f.label);
    expect(figures).not.toContain("Collected today");
    // The address of a squad's leader is shortened for support.
    expect((await table("registrations", "", helper)).rows[0].cells.email).toContain("***");
  });

  it("refuses organisers and students on every address", async () => {
    const student = await cookieFor("participant", { id: "p1", email: "asha@college.edu" });
    for (const cookie of ["", owner.cookie, student]) {
      expect((await get(overviewGet, "", cookie)).status).toBe(401);
      expect((await get(tableGet, "name=events", cookie)).status).toBe(401);
      expect((await get(recordGet, "area=events&id=e1", cookie)).status).toBe(401);
      expect((await act("event.archive", "e1", { reason: "x" }, cookie)).status).toBe(401);
      expect((await exportPost(apiRequest("/api/admin/export", { name: "events" }, cookie))).status).toBe(401);
    }
  });

  it("searches, filters, sorts and pages on the server", async () => {
    await edit((s) => ({ teams: Array.from({ length: 60 }, (_, i) => ({ ...s.teams[0], id: `x${i}`, teamName: `Squad ${String(i).padStart(2, "0")}`, ticketId: `T${i}` })) }));
    const first = await table("registrations", "sort=team&dir=up");
    expect(first).toMatchObject({ total: 60, page: 1, size: 25 });
    expect(first.rows[0].cells.team).toBe("Squad 00");
    expect((await table("registrations", "sort=team&dir=up&page=3")).rows).toHaveLength(10);
    expect((await table("registrations", "page=99")).page).toBe(3);
    expect((await table("registrations", "q=squad+07")).total).toBe(1);
    expect((await table("registrations", "f.event=other")).total).toBe(0);
    expect((await table("registrations", "f.place=approved&f.when=today")).total).toBe(60);
    expect((await get(tableGet, "name=__proto__")).status).toBe(404);
  });

  it("counts the same records that a number on the overview opens", async () => {
    const { figures } = (await get(overviewGet, "")).data.overview as { figures: Array<{ label: string; value: number; kind?: string; href: string }> };
    const names: Record<string, string> = { registrations: "registrations", events: "events", submissions: "submissions", payments: "payments", emails: "emails", alerts: "alerts" };
    for (const f of figures.filter((x) => x.kind !== "money")) {
      const url = new URL(f.href, "http://x");
      expect([f.label, (await table(names[url.pathname.split("/")[2]], url.searchParams.toString())).total]).toEqual([f.label, f.value]);
    }
  });

  it("shows every record page", async () => {
    for (const [area, id] of [["events", "e1"], ["organisers", owner.id], ["people", owner.id], ["registrations", "t1"]]) {
      const res = await get(recordGet, `area=${area}&id=${id}`);
      expect([area, res.status]).toEqual([area, 200]);
    }
    expect((await get(recordGet, "area=events&id=none")).status).toBe(404);
  });

  it("hides a new organiser's events until an admin approves them", async () => {
    const made = await runWorkspaceTransaction(() => registerServerOrganizer({ email: "new@fest.in", password: "StrongPass#2026", name: "New", institution: "New College" }));
    if (!made.ok) throw new Error();
    const cookie = await cookieFor("organizer", made.organizer);
    await send({ action: "upsertEvent", event: makeEvent("e2") }, cookie);
    const seen = async () => (await load("scope=portal&event=e2")).data.events?.some((e: { id: string }) => e.id === "e2");
    expect(await seen()).toBeFalsy();
    expect((await send({ action: "registerTeam", team: makeTeam("t9", "e2") })).status).not.toBe(200);
    expect((await table("organizers", "f.approval=waiting")).total).toBe(1);
    expect((await act("organizer.approve", made.organizer.id)).status).toBe(200);
    expect(await seen()).toBe(true);
    expect((await send({ action: "registerTeam", team: makeTeam("t9", "e2") })).status).toBe(200);
    expect((await act("organizer.decline", made.organizer.id)).status).toBe(400);
  });

  it("pauses and archives with a reason, and writes who, before and after", async () => {
    expect((await act("event.pause", "e1")).status).toBe(400);
    expect((await act("event.pause", "e1", { reason: "Complaint" })).status).toBe(200);
    expect((await send({ action: "registerTeam", team: makeTeam("t2", "e1") })).status).not.toBe(200);
    // An organiser cannot lift the pause by saving the event.
    await send({ action: "upsertEvent", event: makeEvent("e1", { title: "Robo Race" }) }, owner.cookie);
    expect(getServerWorkspace().events[0].pausedAt).toBeTruthy();
    expect((await act("event.resume", "e1")).status).toBe(200);
    expect((await act("event.archive", "e1", { reason: "Over" })).status).toBe(200);
    const [last] = await audit();
    expect(last).toMatchObject({ actor: ADMIN, action: "event.archive", recordId: "e1", after: { stage: "archived", reason: "Over" } });
    const { rows } = await table("audit", "f.about=event");
    expect(rows).toHaveLength(3);
  });

  it("never lets the panel's database role change or delete the audit log", async () => {
    await act("event.pause", "e1", { reason: "x" });
    await expect(pg.exec("update app.audit_log set action = 'x'")).rejects.toThrow();
    await expect(pg.exec("delete from app.audit_log")).rejects.toThrow();
  });

  it("wants a fresh code for refunds, exports, suspending and settings", async () => {
    await age();
    for (const [name, target] of [["payment.refund", "t1"], ["user.suspend", "owner@nitt.edu"], ["settings.set", "emails"], ["registration.cancel", "t1"]]) {
      expect((await act(name, target, { reason: "x", amount: "1", value: "on" })).data.code).toBe("confirm");
    }
    const res = await exportPost(apiRequest("/api/admin/export", { name: "events" }, admin));
    expect((await res.json()).code).toBe("confirm");
    // Looking needs no new code.
    expect((await get(tableGet, "name=payments")).status).toBe(200);
  });

  it("refunds never more than was paid, also when two admins act at once", async () => {
    await edit((s) => ({
      events: s.events.map((e) => ({ ...e, isPaid: true, ticketPrice: 500 })),
      teams: s.teams.map((t) => ({ ...t, paymentStatus: "verified" as const, feeDue: 500, utrNumber: "432190887123" })),
    }));
    expect((await table("payments")).figures).toContainEqual({ label: "Collected", value: 50000, kind: "money" });
    expect((await act("payment.refund", "t1", { amount: "501", reason: "x" })).status).toBe(409);
    expect((await act("payment.refund", "t1", { amount: "100", reason: "" })).status).toBe(400);
    expect((await act("payment.refund", "t1", { amount: "-5", reason: "x" })).status).toBe(400);
    expect((await act("payment.refund", "t1", { amount: "200", reason: "One person left" })).status).toBe(200);
    expect((await table("payments")).rows[0].cells.state).toBe("Partly refunded");
    const both = await Promise.all([act("payment.refund", "t1", { amount: "200", reason: "a" }), act("payment.refund", "t1", { amount: "200", reason: "b" })]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await act("payment.refund", "t1", { amount: "100", reason: "The rest" })).status).toBe(200);
    expect((await table("payments")).rows[0].cells.state).toBe("Refunded");
    expect(teamOf("t1").refundedPaise).toBe(50000);
    const page = (await get(recordGet, "area=payments&id=t1")).data.record;
    expect(page.lists[1].rows).toHaveLength(3);
  });

  it("finds payments that do not fit together", async () => {
    expect(findMismatches()).toEqual([]);
    await edit((s) => ({
      events: s.events.map((e) => ({ ...e, isPaid: true, ticketPrice: 500 })),
      teams: [
        { ...s.teams[0], paymentStatus: "verified" as const, feeDue: 500, utrNumber: "432190887123", cancelledAt: "2026-12-20T10:00:00.000Z" },
        { ...s.teams[0], id: "t2", paymentStatus: "pending" as const, utrNumber: "432190887123" },
      ],
    }));
    expect(findMismatches().map((m) => m.what)).toEqual([
      "Cancelled, but paid money was not refunded.",
      "Two squads sent the same payment number.",
      "Two squads sent the same payment number.",
    ]);
  });

  it("exports a CSV that cannot run formulas, and writes it down", async () => {
    await edit((s) => ({ teams: s.teams.map((t) => ({ ...t, teamName: '=HYPERLINK("http://evil","x")' })) }));
    const res = await exportPost(apiRequest("/api/admin/export", { name: "registrations", query: "f.event=e1" }, admin));
    expect(res.headers.get("content-type")).toContain("text/csv");
    expect(await res.text()).toContain(`"'=HYPERLINK(""http://evil"",""x"")"`);
    expect((await audit())[0]).toMatchObject({ action: "export.csv", after: { rows: 1, event: "e1" } });
    expect(toCsv([{ key: "a", label: "A", kind: "money" }], [{ id: "1", cells: { a: 12345 } }])).toContain("123.45");
  });

  it("signs a person out everywhere, and keeps private notes", async () => {
    const { rows } = await table("users", "q=owner@nitt.edu", helper);
    expect((await act("user.signOut", rows[0].id, {}, helper)).status).toBe(200);
    expect((await load("scope=organizer", owner.cookie)).status).toBe(401);
    expect((await act("note.add", rows[0].id, { area: "people", body: "Called on Monday" }, helper)).status).toBe(200);
    expect((await get(recordGet, `area=people&id=${rows[0].id}`)).data.record.notes).toMatchObject([{ body: "Called on Monday", by: HELPER }]);
    expect((await act("note.add", "t1", { area: "payments", body: "x" }, helper)).status).toBe(400);
  });

  it("switches registration off for the whole site, and never sends a key", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_secret_value");
    expect((await act("settings.set", "registrations", { value: "off" })).status).toBe(200);
    expect((await send({ action: "registerTeam", team: makeTeam("t5", "e1") })).status).toBe(403);
    const { data } = await get(settingsGet, "");
    expect(data.settings.registrations).toBe(false);
    expect(JSON.stringify(data)).not.toContain("re_secret_value");
    expect((await act("settings.set", "constructor", { value: "x" })).status).toBe(400);
    expect((await act("settings.set", "supportEmail", { value: "not an address" })).status).toBe(400);
    vi.unstubAllEnvs();
  });

  it("groups repeated alerts, and marks them checked or fixed", async () => {
    const raise = () => callAccounts<{ email: boolean }>("app_alert_raise", { p_key: "k", p_severity: "serious", p_title: "Something broke", p_details: {} });
    expect([(await raise()).email, (await raise()).email, (await raise()).email]).toEqual([true, false, false]);
    const [alert] = (await table("alerts")).rows;
    expect(alert.cells).toMatchObject({ count: 3, state: "Open" });
    expect((await act("alert.set", alert.id, { status: "fixed" })).status).toBe(200);
    expect((await table("alerts", "f.state=open")).total).toBe(0);
    await raise();
    expect((await table("alerts")).total).toBe(2);
    expect((await act("alert.set", alert.id, { status: "open" })).status).toBe(409);
  });

  it("runs the daily jobs only with the secret, and tests the copy it makes", async () => {
    const cron = (secret?: string) => cronGet(new Request("http://localhost/api/cron/daily", { headers: secret ? { authorization: `Bearer ${secret}` } : {} }));
    expect((await cron()).status).toBe(401);
    expect((await cron("undefined")).status).toBe(401);
    vi.stubEnv("CRON_SECRET", "a-long-secret");
    expect((await cron("a-long-secreT")).status).toBe(401);
    const res = await cron("a-long-secret");
    expect((await res.json()).report).toMatchObject({ backupOk: true, mismatches: 0 });
    expect((await table("backups")).rows[0].cells.state).toBe("Works");
    vi.unstubAllEnvs();
  });

  it("makes one backup a day from the hourly check, without the host's timer", async () => {
    const count = async () => (await pg.query<{ n: number }>("select count(*)::int as n from app.backups")).rows[0].n;
    await pg.exec("delete from app.rate_limits");
    resetRateLimits();
    const before = await count();
    await runDailyJobsIfDue();
    await runDailyJobsIfDue();
    expect(await count()).toBe(before + 1);
  });

  it("puts a backup back, removes what came later, and can undo that", async () => {
    const rows = async () => (await pg.query<{ id: string; payload: object }>("select id, payload from public.app_workspace_state order by id")).rows;
    await pg.exec(`insert into public.app_workspace_state (id, payload) values ('rec:events:a', '{"c":"events","k":"a","d":{"n":1}}') on conflict (id) do update set payload = excluded.payload`);
    const made = await callAccounts<{ id: number }>("app_backup_take", { p_reason: "test" });
    await pg.exec(`update public.app_workspace_state set payload = '{"c":"events","k":"a","d":{"n":2}}' where id = 'rec:events:a';
      insert into public.app_workspace_state (id, payload) values ('rec:events:b', '{"c":"events","k":"b","d":{}}')`);
    const done = await callAccounts<{ ok: boolean; undo: number }>("app_backup_restore", { p_backup: made.id });
    expect(done.ok).toBe(true);
    expect(await rows()).toMatchObject([{ payload: { d: { n: 1 } } }, { payload: { del: true } }]);
    await callAccounts("app_backup_restore", { p_backup: done.undo });
    expect(await rows()).toMatchObject([{ payload: { d: { n: 2 } } }, { payload: { d: {} } }]);
    await pg.exec("delete from public.app_workspace_state");
  });
});
