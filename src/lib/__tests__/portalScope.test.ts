import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST as participantsPost } from "@/app/api/participants/route";
import { GET as manifestGet } from "@/app/manifest.webmanifest/route";
import {
  getPushSubscribersForEvent,
  getServerWorkspace,
  resetServerWorkspace,
  upsertServerPushSubscription,
} from "../serverStore";
import { getMyTeams, useStore } from "../store";
import { getPortalRequest, parsePosterCode } from "../portalScope";
import { apiRequest, load, makeEvent, makeOrganizer, makeTeam, send } from "./support/api";

type Listed = { id: string; orgId: string };
const ids = (events: Listed[]) => events.map((e) => e.id).sort();

describe("The portal shows one organisation", () => {
  beforeEach(async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    resetServerWorkspace();
    const north = await makeOrganizer("north@college.edu");
    const south = await makeOrganizer("south@college.edu");
    await send({ action: "upsertEvent", event: makeEvent("north-1") }, north.cookie);
    await send({ action: "upsertEvent", event: makeEvent("north-2") }, north.cookie);
    await send({ action: "upsertEvent", event: makeEvent("south-1") }, south.cookie);
    const alert = (id: string, eventId: string) => ({
      action: "broadcastEventAlert",
      alert: { id, eventId, title: id, message: "Hello", category: "general", channel: "in_app", createdAt: new Date().toISOString() },
    });
    await send(alert("a-north", "north-1"), north.cookie);
    await send(alert("a-south", "south-1"), south.cookie);
  });

  it("lists the scanned event's organisation and nothing else", async () => {
    const { data } = await load("scope=portal&event=north-1");
    expect(ids(data.events)).toEqual(["north-1", "north-2"]);
    expect(data.org.name).toBe("NIT Trichy");
    expect(data.eventAlerts.map((a: { id: string }) => a.id)).toEqual(["a-north"]);
    expect(JSON.stringify(data)).not.toContain("south-1");
    // The code for all events of the organisation gives the same list.
    const all = await load(`scope=portal&org=${data.org.id}`);
    expect(ids(all.data.events)).toEqual(["north-1", "north-2"]);
  });

  it("lists nothing without a code, or with one that is unknown", async () => {
    for (const query of ["", "&event=gone", "&org=nope", "&event=gone&org=nope"]) {
      const { data } = await load(`scope=portal${query}`);
      expect(data.org).toBeNull();
      expect(data.events).toEqual([]);
      expect(data.eventAlerts).toEqual([]);
    }
  });

  it("does not let an event claim another organisation", async () => {
    const south = (await load("scope=portal&event=south-1")).data.org.id;
    const other = await makeOrganizer("other@college.edu");
    await send({ action: "upsertEvent", event: makeEvent("fake", { orgId: south }) }, other.cookie);
    expect(ids((await load(`scope=portal&org=${south}`)).data.events)).toEqual(["south-1"]);
  });

  it("tells the organizer which organisation their posters name", async () => {
    const north = await makeOrganizer("fresh@college.edu");
    await send({ action: "upsertEvent", event: makeEvent("fresh-1") }, north.cookie);
    const mine = (await load("scope=organizer", north.cookie)).data.events[0];
    expect(mine.orgId).toBe((await load("scope=portal&event=fresh-1")).data.org.id);
  });

  it("keeps a student's own pass and its event after scanning another college", async () => {
    await send({ action: "registerTeam", team: makeTeam("tm-1", "south-1") });
    const ticketId = getServerWorkspace().teams[0].ticketId;
    const org = (await load("scope=portal&event=north-1")).data.org.id;
    const res = await participantsPost(
      apiRequest("/api/participants", { action: "sync", orgId: org, passes: [{ teamId: "tm-1", ticketId }] })
    );
    const data = await res.json();
    expect(ids(data.events)).toEqual(["south-1"]);
    expect(data.eventAlerts.map((a: { id: string }) => a.id)).toEqual(["a-south"]);

    useStore.getState().resetAll();
    useStore.getState().mergeStudentWorkspace(data);
    const north = (await load("scope=portal&event=north-1")).data;
    useStore.getState().mergeServerWorkspace(north, "portal");
    const state = useStore.getState();
    expect(getMyTeams(state)).toHaveLength(1);
    expect(ids(state.events as Listed[])).toEqual(["north-1", "north-2", "south-1"]);
    expect(ids(state.eventAlerts as unknown as Listed[])).toEqual(["a-north", "a-south"]);
  });

  it("removes events of the last college that the student has no pass for", async () => {
    useStore.getState().resetAll();
    const merge = async (event: string) =>
      useStore
        .getState()
        .mergeServerWorkspace((await load(`scope=portal&event=${event}`)).data, "portal");
    await merge("south-1");
    await merge("north-1");
    expect(ids(useStore.getState().events as Listed[])).toEqual(["north-1", "north-2"]);
  });

  it("sends phone alerts only to devices of that organisation or squad", async () => {
    const north = (await load("scope=portal&event=north-1")).data.org.id;
    const sub = (endpoint: string, extra: object) =>
      upsertServerPushSubscription({ id: endpoint, endpoint, keys: { p256dh: "k", auth: "a" }, createdAt: "", ...extra });
    sub("org", { orgId: north });
    sub("squad", { eventIds: ["north-1"] });
    sub("other-squad", { eventIds: ["south-1"] });
    sub("old-everything", {});
    const event = getServerWorkspace().events.find((e) => e.id === "north-1")!;
    expect(getPushSubscribersForEvent(event).map((s) => s.endpoint).sort()).toEqual(["org", "squad"]);
  });
});

describe("Which organisation a device shows", () => {
  const saved = { id: "aaa", name: "A" };

  it("follows the newest scan, also from the home screen icon", () => {
    expect(getPortalRequest("?view=portal&event=e1", saved)).toEqual({ event: "e1" });
    expect(getPortalRequest("?view=portal&org=bbb", saved)).toEqual({ org: "bbb" });
    expect(getPortalRequest("?view=portal", saved)).toEqual({ org: "aaa" });
    expect(getPortalRequest("?view=portal", null)).toBeNull();
    // An installed iPhone app starts with empty storage, so its address decides.
    expect(getPortalRequest("?view=portal&org=bbb&from=home", null)).toEqual({ org: "bbb" });
    expect(getPortalRequest("?view=portal&org=bbb&from=home", saved)).toEqual({ org: "aaa" });
  });

  it("reads poster codes and refuses everything else", () => {
    expect(parsePosterCode("https://x.app/?view=portal&event=e1")).toEqual({ event: "e1" });
    expect(parsePosterCode("https://x.app/?view=portal&org=abc")).toEqual({ org: "abc" });
    expect(parsePosterCode("https://evil.example/login")).toBeNull();
    expect(parsePosterCode("FESTRA|TKT|a|b|c|d")).toBeNull();
  });

  it("installs an app that opens on the scanned college", async () => {
    const start = async (query: string) =>
      (await manifestGet(new Request(`http://localhost/manifest.webmanifest${query}`)).json()).start_url;
    expect(await start("?org=abc123")).toBe("/?view=portal&org=abc123&from=home");
    expect(await start("?view=portal&event=e1")).toBe("/?view=portal&event=e1&from=home");
    expect(await start("")).toBe("/");
  });
});
