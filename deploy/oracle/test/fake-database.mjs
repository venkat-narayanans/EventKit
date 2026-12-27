// Stands in for Supabase in the server test: one college with 10 events and 500 squads of 4.
// It never leaves the test machine, and the real database is never used.
import { createServer } from "node:http";

const at = new Date().toISOString();
const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 16);
const rows = new Map();
const add = (c, k, d) => rows.set(`rec:${c}:${k}`, { id: `rec:${c}:${k}`, payload: { c, k, n: rows.size, d }, updated_at: at });

add("meta", "imported", at);
add("organizers", "org@test.invalid", { id: "org-1", name: "Test", email: "org@test.invalid", institution: "Test College", role: "organizer", createdAt: at });
for (let e = 0; e < 10; e++) {
  add("events", `ev-${e}`, {
    id: `ev-${e}`, ownerId: "org-1", festId: "f", title: `Event ${e}`, category: "hackathon", tagline: "A test event",
    description: "What happens at this event. ".repeat(20), accentColor: "#3b82f6", venue: "Main hall",
    startDate: day(10), endDate: day(11), registrationDeadline: day(9), teamSizeMin: 1, teamSizeMax: 4, maxTeams: 100,
    isPaid: false, ticketPrice: 0, prizes: { first: "1", second: "2", third: "3", pool: "6" }, rules: ["Be on time."],
  });
}
for (let t = 0; t < 500; t++) {
  const member = (m) => ({ id: `m-${t}-${m}`, name: `Student ${t} ${m}`, email: `s${t}.${m}@test.invalid`, college: "Test College", role: m ? "member" : "lead", present: false });
  add("teams", `tm-${t}`, {
    id: `tm-${t}`, eventId: `ev-${t % 10}`, teamName: `Squad ${t}`, leaderName: `Student ${t} 0`, leaderEmail: `s${t}.0@test.invalid`,
    collegeName: "Test College", members: [0, 1, 2, 3].map(member), ticketId: `FZ-TEST-${String(t).padStart(12, "0")}`,
    paymentStatus: "free", registeredAt: at, checkedIn: false,
  });
}

const calls = {
  app_rate_hit: () => ({ allowed: true, retryAfterSeconds: 0 }),
  app_settings_read: () => ({}),
  app_session_find: () => [{ id: "s-1", userId: "p-1", email: "org@test.invalid", kind: "organizer", accountId: "org-1", signedInAt: at, confirmedAt: null, secondStepAt: null, role: null }],
  app_backup_take: () => ({ id: 1, rows: rows.size }),
  app_backup_check: () => ({ ok: true }),
};
let reads = 0;
createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  const send = (body) => {
    // About what the real database takes from the same city.
    setTimeout(() => res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(body)), 15);
  };
  req.resume();
  if (url.pathname === "/reads") return res.end(String(reads));
  if (url.pathname.startsWith("/auth/")) return send({ external: { google: true } });
  if (url.pathname.startsWith("/rest/v1/rpc/")) return send((calls[url.pathname.slice(13)] || (() => ({})))());
  reads++;
  const get = (name) => url.searchParams.get(name) || "";
  let found = [...rows.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
  for (const id of url.searchParams.getAll("id")) {
    if (id.startsWith("gt.")) found = found.filter((r) => r.id > id.slice(3).replaceAll('"', ""));
    if (id.startsWith("in.")) found = found.filter((r) => id.includes(r.id));
  }
  if (get("updated_at").startsWith("gt.")) found = found.filter((r) => Date.parse(r.updated_at) > Date.parse(get("updated_at").slice(3)));
  send(found.slice(0, Number(get("limit")) || 1000));
}).listen(54321, "127.0.0.1");
