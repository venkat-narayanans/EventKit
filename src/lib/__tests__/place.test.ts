import { afterEach, describe, expect, it, vi } from "vitest";
import { accountsSpace } from "../accountsDb";
import { allowsTestCheckout } from "../payments";
import { originOf, place } from "../place";
import { keyedHash } from "../serverKeys";

afterEach(() => vi.unstubAllEnvs());

const onVercel = () => vi.stubEnv("VERCEL_ENV", "production");
const onOwnServer = () => {
  vi.stubEnv("VERCEL_ENV", "");
  vi.stubEnv("FEZTRA_PLACE", "production");
};

describe("Our own server", () => {
  it("is the live site: same data, same keys, no pretend payments", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("FESTRA_ALLOW_TEST_CHECKOUT", "true");
    vi.stubEnv("FESTRA_SIGNING_SECRET", "the-same-secret-on-both-hosts");
    onVercel();
    const before = keyedHash("certificates", "ev-1");
    onOwnServer();
    expect(place()).toBe("production");
    expect(accountsSpace()).toBe("live");
    expect(allowsTestCheckout()).toBe(false);
    expect(keyedHash("certificates", "ev-1")).toBe(before);
  });

  it("refuses to run without its secret instead of making one up", () => {
    onOwnServer();
    vi.stubEnv("FESTRA_SIGNING_SECRET", "");
    vi.stubEnv("TICKET_SIGNING_SECRET", "");
    expect(() => keyedHash("limits", "x")).toThrow("FESTRA_SIGNING_SECRET");
  });

  it("sends people back to the address they came from, not to localhost", () => {
    const request = new Request("http://localhost:3001/auth/callback", { headers: { host: "feztra.online" } });
    onOwnServer();
    expect(originOf(request)).toBe("https://feztra.online");
    vi.unstubAllEnvs();
    expect(originOf(request)).toBe("http://localhost:3001");
  });
});
