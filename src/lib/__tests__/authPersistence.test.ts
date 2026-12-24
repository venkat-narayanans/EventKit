import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  completeServerOrganizerSetup,
  getServerWorkspace,
  resetServerWorkspace,
  upsertOAuthServerOrganizer,
  upsertOAuthServerParticipant,
} from "../serverStore";
import { POST as organizerAuthPost } from "@/app/api/auth/organizer/route";
import { DELETE as sessionDelete } from "@/app/api/auth/session/route";
import { GET as warmupGet } from "@/app/api/auth/warmup/route";
import { GET as healthGet } from "@/app/api/health/route";
import { POST as checkoutPost } from "@/app/api/payments/checkout/route";
import { POST as verifyPost } from "@/app/api/payments/verify/route";
import { POST as workspacePost } from "@/app/api/workspace/route";
import { cookieFor } from "./support/api";

describe("Cross-Device Organizer, Payment Persistence & OWASP Top 10 Security", () => {
  beforeEach(() => {
    resetServerWorkspace();
  });

  it("persists verified subscription from /api/payments/verify across workspace syncs and later logins", async () => {
    const regReq = new Request("https://eventkit-psi.vercel.app/api/auth/organizer", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Host: "eventkit-psi.vercel.app",
        Origin: "https://eventkit-psi.vercel.app",
      },
      body: JSON.stringify({
        action: "register",
        email: "Lead@College.Edu",
        password: "StrongPassword#2026",
        name: "Ananya Rao",
        institution: "NIT Surathkal",
        plan: "pro",
      }),
    });
    const regRes = await organizerAuthPost(regReq);
    const regData = await regRes.json();
    expect(regRes.status).toBe(200);
    expect(regData.ok).toBe(true);
    expect(regData.organizer.email).toBe("lead@college.edu");
    expect(regData.organizer.subscriptionStatus).toBe("verified");
    expect(regData.organizer.passwordConfigured).toBe(true);

    const cookie = await cookieFor("organizer", regData.organizer);

    // Ensure raw password is hashed with scrypt and never stored plaintext
    const storedOrg = getServerWorkspace().organizers.find(
      (o) => o.email === "lead@college.edu"
    );
    expect(storedOrg?.password.startsWith("festra$scrypt$")).toBe(true);

    // Client cannot spoof subscription verification via /api/auth/organizer (OWASP A01)
    const spoofRes = await organizerAuthPost(
      new Request("https://eventkit-psi.vercel.app/api/auth/organizer", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Host: "eventkit-psi.vercel.app",
          Origin: "https://eventkit-psi.vercel.app",
        },
        body: JSON.stringify({
          action: "verifySubscription",
          organizerId: regData.organizer.id,
          orderId: "fake_order",
          paymentId: "fake_pay",
        }),
      })
    );
    expect(spoofRes.status).toBe(403);

    // Perform signed sandbox checkout -> /api/payments/verify
    const checkoutRes = await checkoutPost(
      new Request("https://eventkit-psi.vercel.app/api/payments/checkout", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          cookie,
          Host: "eventkit-psi.vercel.app",
          Origin: "https://eventkit-psi.vercel.app",
        },
        body: JSON.stringify({ plan: "pro", email: "lead@college.edu" }),
      })
    );
    const checkoutData = await checkoutRes.json();
    expect(checkoutRes.status).toBe(200);

    const verRes = await verifyPost(
      new Request("https://eventkit-psi.vercel.app/api/payments/verify", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          cookie,
          Host: "eventkit-psi.vercel.app",
          Origin: "https://eventkit-psi.vercel.app",
        },
        body: JSON.stringify({
          plan: "pro",
          razorpayOrderId: checkoutData.orderId,
          sandboxToken: checkoutData.sandboxToken,
          organizerId: regData.organizer.id,
          email: "lead@college.edu",
        }),
      })
    );
    const verData = await verRes.json();
    expect(verRes.status).toBe(200);
    expect(verData.verified).toBe(true);
    expect(verData.organizer?.subscriptionStatus).toBe("verified");

    // Subsequent workspace sync must NOT reset subscriptionStatus
    await workspacePost(
      new Request("https://eventkit-psi.vercel.app/api/workspace", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          cookie,
          Host: "eventkit-psi.vercel.app",
          Origin: "https://eventkit-psi.vercel.app",
        },
        body: JSON.stringify({ action: "syncWorkspace", workspace: { events: [] } }),
      })
    );

    // Log in again later -> must remain verified without re-hitting payment gate
    const loginRes = await organizerAuthPost(
      new Request("https://eventkit-psi.vercel.app/api/auth/organizer", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Host: "eventkit-psi.vercel.app",
          Origin: "https://eventkit-psi.vercel.app",
        },
        body: JSON.stringify({
          action: "login",
          email: "lead@college.edu",
          password: "StrongPassword#2026",
        }),
      })
    );
    const loginData = await loginRes.json();
    expect(loginRes.status).toBe(200);
    expect(loginData.ok).toBe(true);
    expect(loginData.organizer.subscriptionStatus).toBe("verified");
    expect(loginData.organizer.id).toBe(regData.organizer.id);
  });

  it("enforces password setup for Google OAuth organizers and blocks weak passwords (OWASP A07)", async () => {
    const org = upsertOAuthServerOrganizer({
      email: "dean@mit.edu",
      name: "Prof. Karthik",
      supabaseUserId: "supa-uuid-12345678",
    });
    expect(org.authProvider).toBe("google");
    expect(org.passwordConfigured).toBe(false);

    // Password login rejected before setup
    const loginAttempt = await organizerAuthPost(
      new Request("https://eventkit-psi.vercel.app/api/auth/organizer", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Host: "eventkit-psi.vercel.app",
          Origin: "https://eventkit-psi.vercel.app",
        },
        body: JSON.stringify({
          action: "login",
          email: "dean@mit.edu",
          password: "AnyGuessPassword123",
        }),
      })
    );
    const loginJson = await loginAttempt.json();
    expect(loginAttempt.status).toBe(401);
    expect(loginJson.error).toMatch(/Continue with Google/);

    // Weak password rejected
    const weakSetup = completeServerOrganizerSetup({
      organizerId: org.id,
      email: "dean@mit.edu",
      name: "Prof. Karthik",
      institution: "MIT",
      password: "password",
    });
    expect(weakSetup.ok).toBe(false);

    // Strong password completes setup and permits email login afterwards
    const goodSetup = completeServerOrganizerSetup({
      organizerId: org.id,
      email: "dean@mit.edu",
      name: "Prof. Karthik",
      institution: "MIT Manipal",
      password: "KarthikMit#2026",
    });
    expect(goodSetup.ok).toBe(true);
    if (goodSetup.ok) {
      expect(goodSetup.organizer.passwordConfigured).toBe(true);
      expect(goodSetup.organizer.institution).toBe("MIT Manipal");
    }

    const postSetupLogin = await organizerAuthPost(
      new Request("https://eventkit-psi.vercel.app/api/auth/organizer", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Host: "eventkit-psi.vercel.app",
          Origin: "https://eventkit-psi.vercel.app",
        },
        body: JSON.stringify({
          action: "login",
          email: "dean@mit.edu",
          password: "KarthikMit#2026",
        }),
      })
    );
    expect(postSetupLogin.status).toBe(200);

    const part = upsertOAuthServerParticipant({
      email: "student@mit.edu",
      name: "Meera Nair",
      supabaseUserId: "supa-part-99999999",
    });
    expect(part.participant.email).toBe("student@mit.edu");
  });

  it("rejects cross-site CSRF, unauthenticated setup, and javascript: submission URLs (OWASP A01/A03)", async () => {
    const forgedAuth = await organizerAuthPost(
      new Request("https://eventkit-psi.vercel.app/api/auth/organizer", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Host: "eventkit-psi.vercel.app",
          Origin: "https://evil.example.com",
        },
        body: JSON.stringify({ action: "login", email: "a@b.com", password: "password123" }),
      })
    );
    expect(forgedAuth.status).toBe(403);

    const unauthSetup = await organizerAuthPost(
      new Request("https://eventkit-psi.vercel.app/api/auth/organizer", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Host: "eventkit-psi.vercel.app",
          Origin: "https://eventkit-psi.vercel.app",
        },
        body: JSON.stringify({
          action: "completeSetup",
          name: "Hacker",
          institution: "Evil",
          password: "ValidPass99!",
        }),
      })
    );
    expect(unauthSetup.status).toBe(401);

    const xssUrlRes = await workspacePost(
      new Request("https://eventkit-psi.vercel.app/api/workspace", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Host: "eventkit-psi.vercel.app",
          Origin: "https://eventkit-psi.vercel.app",
        },
        body: JSON.stringify({
          action: "submitMilestone",
          submission: {
            id: "sub-xss",
            teamId: "tm-1",
            teamName: "Team X",
            eventId: "evt-1",
            phase: 1,
            problemStatement: "Test",
            techStack: [],
            githubRepoUrl: "javascript:alert(document.cookie)",
            commitsCount: 0,
            submittedAt: new Date().toISOString(),
          },
        }),
      })
    );
    expect(xssUrlRes.status).toBe(400);

    const forgedLogout = await sessionDelete(
      new Request("https://eventkit-psi.vercel.app/api/auth/session", {
        method: "DELETE",
        headers: {
          Host: "eventkit-psi.vercel.app",
          Origin: "https://evil.example.com",
        },
      })
    );
    expect(forgedLogout.status).toBe(403);
  });

  it("wakes hibernating Supabase Auth cleanly in /api/auth/warmup before OAuth redirect", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon_key");

    let callCount = 0;
    vi.stubGlobal("fetch", async () => {
      callCount++;
      if (callCount === 1) {
        return new Response("<!DOCTYPE html>526 Invalid SSL", { status: 526 });
      }
      return new Response(JSON.stringify({ external: { google: true } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    try {
      const res = await warmupGet(new Request("https://festra.test/api/auth/warmup"));
      const data = await res.json();
      expect(res.status).toBe(200);
      expect(data.ok).toBe(true);
      expect(data.googleEnabled).toBe(true);
      expect(data.attempts).toBe(2);

      // Persistent 526 returns structured JSON 503 so client shows inline retry instead of raw Cloudflare HTML
      vi.stubGlobal("fetch", async () => new Response("526", { status: 526 }));
      const sleepingRes = await warmupGet(new Request("https://festra.test/api/auth/warmup"));
      const sleepingData = await sleepingRes.json();
      expect(sleepingRes.status).toBe(503);
      expect(sleepingData.waking).toBe(true);
      expect(sleepingData.error).toContain("waking up");
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  });

  it("pings Supabase auth and DB status via /api/health?keepalive=1 without caching across forced probes", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon_key");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service_key");

    vi.stubGlobal("fetch", async () =>
      new Response(JSON.stringify({ external: { google: true } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );

    try {
      const res = await healthGet(
        new Request("https://eventkit-psi.vercel.app/api/health?keepalive=1")
      );
      const data = await res.json();
      expect(res.status).toBe(200);
      expect(data.ok).toBe(true);
      expect(data.supabase.authOk).toBe(true);
      expect(data.supabase.authStatus).toBe(200);
      expect(data.supabase.dbOk).toBe(true);
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  });
});
