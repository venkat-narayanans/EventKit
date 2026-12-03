import { describe, it, expect, beforeEach } from "vitest";
import {
  resetServerWorkspace,
  upsertOAuthServerOrganizer,
  upsertOAuthServerParticipant,
} from "../serverStore";
import { POST as organizerAuthPost } from "@/app/api/auth/organizer/route";
import { DELETE as sessionDelete } from "@/app/api/auth/session/route";

describe("Cross-Device Organizer & Google OAuth Persistence", () => {
  beforeEach(() => {
    resetServerWorkspace();
  });

  it("registers an organizer on the server, persists verified subscription, and allows later login", async () => {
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
    expect(regData.organizer.subscriptionStatus).toBe("pending_payment");

    // Verify subscription payment on server
    const verReq = new Request("https://eventkit-psi.vercel.app/api/auth/organizer", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Host: "eventkit-psi.vercel.app",
        Origin: "https://eventkit-psi.vercel.app",
      },
      body: JSON.stringify({
        action: "verifySubscription",
        organizerId: regData.organizer.id,
        email: "lead@college.edu",
        plan: "pro",
        orderId: "order_test_1",
        paymentId: "pay_test_1",
      }),
    });
    const verRes = await organizerAuthPost(verReq);
    const verData = await verRes.json();
    expect(verRes.status).toBe(200);
    expect(verData.organizer.subscriptionStatus).toBe("verified");

    // Log in later from another browser/session
    const loginReq = new Request("https://eventkit-psi.vercel.app/api/auth/organizer", {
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
    });
    const loginRes = await organizerAuthPost(loginReq);
    const loginData = await loginRes.json();
    expect(loginRes.status).toBe(200);
    expect(loginData.ok).toBe(true);
    expect(loginData.organizer.subscriptionStatus).toBe("verified");
    expect(loginData.organizer.id).toBe(regData.organizer.id);
  });

  it("provisions Google OAuth organizers & participants and prompts Google login for password attempts", async () => {
    const org = upsertOAuthServerOrganizer({
      email: "dean@mit.edu",
      name: "Prof. Karthik",
      supabaseUserId: "supa-uuid-12345678",
    });
    expect(org.authProvider).toBe("google");
    expect(org.email).toBe("dean@mit.edu");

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
    expect(loginJson.error).toMatch(/Google Sign-In/i);

    const part = upsertOAuthServerParticipant({
      email: "student@mit.edu",
      name: "Meera Nair",
      supabaseUserId: "supa-part-99999999",
    });
    expect(part.participant.email).toBe("student@mit.edu");
  });

  it("rejects cross-site CSRF on organizer auth and session logout", async () => {
    const forgedAuth = await organizerAuthPost(
      new Request("https://eventkit-psi.vercel.app/api/auth/organizer", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://evil.example.com",
        },
        body: JSON.stringify({ action: "login", email: "a@b.com", password: "password123" }),
      })
    );
    expect(forgedAuth.status).toBe(403);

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
});
