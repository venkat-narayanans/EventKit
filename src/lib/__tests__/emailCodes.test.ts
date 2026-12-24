import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as codeGet, POST as codePost } from "@/app/api/auth/code/route";
import { POST as organizerPost } from "@/app/api/auth/organizer/route";
import { setAccountsDb, type AccountsDb } from "../accountsDb";
import { openAccountsDbFor, startLocalPostgres } from "../localAccountsDb";
import { getServerWorkspace, registerServerOrganizer, resetServerWorkspace, runWorkspaceTransaction } from "../serverStore";
import { apiRequest, load } from "./support/api";

const outbox = vi.hoisted(() => [] as Array<{ to: string; subject: string; html: string }>);
vi.mock("@/lib/resend", () => ({
  sendEmails: async (_key: string, _from: string, emails: typeof outbox) => {
    outbox.push(...emails);
    return emails.map(() => true);
  },
}));

const EMAIL = "lead@college.edu";
let pg: Awaited<ReturnType<typeof startLocalPostgres>>;
let db: AccountsDb;

const post = async (body: Record<string, unknown>, cookie = "", ip = "10.2.0.1") => {
  const res = await codePost(apiRequest("/api/auth/code", { email: EMAIL, ...body }, cookie, ip));
  const cookies = res.headers.getSetCookie().find((c) => c.startsWith("festra_session="));
  return { status: res.status, data: await res.json(), cookie: cookies?.split(";")[0] || "" };
};
const lastCode = () => outbox.at(-1)!.html.match(/>(\d{6})</)![1];
const wrongFor = (code: string) => (code === "111111" ? "222222" : "111111");
const later = (minutes: number) =>
  pg.exec(`update app.sign_in_codes set created_at = created_at - interval '${minutes} minutes',
    expires_at = expires_at - interval '${minutes} minutes'`);
const send = async (email = EMAIL) => {
  const res = await post({ action: "send", email });
  expect(res.status).toBe(200);
  return lastCode();
};
const verify = (code: string, more = {}) => post({ action: "verify", role: "organizer", code, ...more });

describe("Signing in with a code by email", () => {
  beforeEach(async () => {
    vi.stubEnv("RESEND_API_KEY", "test");
    vi.stubEnv("EMAIL_FROM_ADDRESS", "App <hello@example.edu>");
    pg ??= await startLocalPostgres();
    db ??= await openAccountsDbFor(pg);
    setAccountsDb(db);
    await pg.exec("delete from app.sign_in_codes; delete from app.rate_limits");
    resetServerWorkspace();
    outbox.length = 0;
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("stays off until the site can send emails", async () => {
    vi.stubEnv("EMAIL_FROM_ADDRESS", "");
    expect(await (await codeGet()).json()).toEqual({ enabled: false });
    expect((await post({ action: "send" })).status).toBe(404);
    expect(outbox).toHaveLength(0);
  });

  it("signs a new person in once, and never twice with one code", async () => {
    const code = await send();
    const res = await verify(code);
    expect(res.status).toBe(200);
    expect((await load("scope=organizer", res.cookie)).data.organizer.email).toBe(EMAIL);
    expect((await verify(code)).data.reason).toBe("expired");
  });

  it("says the same for an address with and without an account", async () => {
    await runWorkspaceTransaction(() =>
      registerServerOrganizer({ email: EMAIL, password: "StrongPass#2026", name: "A", institution: "NIT" })
    );
    const known = await post({ action: "send" });
    const unknown = await post({ action: "send", email: "nobody@college.edu" });
    expect(known.data).toEqual(unknown.data);
    expect(known.status).toBe(unknown.status);
  });

  it("refuses an old code, a replaced code and another person's code", async () => {
    const first = await send();
    await later(2);
    const second = await send();
    if (first !== second) expect((await verify(first)).status).toBe(401);
    expect((await verify(second, { email: "other@college.edu" })).status).toBe(410);
    await later(11);
    expect((await verify(second)).data.reason).toBe("expired");
  });

  it("kills a code after five wrong tries, even when they arrive together", async () => {
    const code = await send();
    const tries = await Promise.all(Array.from({ length: 8 }, () => verify(wrongFor(code))));
    expect(tries.filter((t) => t.status === 401)).toHaveLength(4);
    expect((await verify(code)).data.reason).toBe("too_many");
  });

  it("lets only one of several simultaneous uses in", async () => {
    const code = await send();
    const uses = await Promise.all(Array.from({ length: 5 }, () => verify(code)));
    expect(uses.filter((u) => u.status === 200)).toHaveLength(1);
  });

  it("limits how often codes are sent", async () => {
    await send();
    const again = await post({ action: "send" });
    expect(again.status).toBe(429);
    expect(again.data.retryAfterSeconds).toBeGreaterThan(50);
    for (let i = 0; i < 4; i++) {
      await later(2);
      await send();
    }
    await later(2);
    expect((await post({ action: "send" })).status).toBe(429);
    expect(outbox).toHaveLength(5);
  });

  it("limits one network across many addresses", async () => {
    for (let i = 0; i < 100; i++) await post({ action: "send", email: `s${i}@college.edu` }, "", "10.2.0.9");
    expect((await post({ action: "send", email: "s101@college.edu" }, "", "10.2.0.9")).status).toBe(429);
  });

  it("never stores or logs the code", async () => {
    const lines: unknown[] = [];
    for (const name of ["log", "info", "warn", "error"] as const) {
      vi.spyOn(console, name).mockImplementation((...args) => void lines.push(args));
    }
    const code = await send();
    await verify(wrongFor(code));
    const { rows } = await pg.query("select * from app.sign_in_codes");
    expect(JSON.stringify(rows)).not.toContain(`"${code}"`);
    expect(JSON.stringify(rows)).toMatch(/[0-9a-f]{64}/);
    expect(JSON.stringify(lines)).not.toContain(code);
  });

  it("drops a password that a stranger set for this address", async () => {
    await runWorkspaceTransaction(() =>
      registerServerOrganizer({ email: EMAIL, password: "StrongPass#2026", name: "A", institution: "NIT" })
    );
    expect((await verify(await send())).status).toBe(200);
    expect(getServerWorkspace().organizers[0].password).toBe("");
    const login = await organizerPost(
      apiRequest("/api/auth/organizer", { action: "login", email: EMAIL, password: "StrongPass#2026" }, "", "10.2.0.3")
    );
    expect(login.status).toBe(401);
  });
});
