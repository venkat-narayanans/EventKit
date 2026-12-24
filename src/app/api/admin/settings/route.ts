import { NextResponse } from "next/server";
import { NO_STORE } from "@/lib/apiSession";
import { DEFAULT_GATEWAY } from "@/lib/gateways/info";
import { getGateway } from "@/lib/gateways";
import { SITE_NAME } from "@/lib/seo";
import { readSettings } from "@/lib/siteSettings";
import { adminRoute } from "@/lib/staff";

export const dynamic = "force-dynamic";

/** What is switched on, and which keys exist. A key itself never leaves the server. */
export const GET = adminRoute("settings.manage", async () => {
  const has = (...names: string[]) => names.every((n) => Boolean(process.env[n]));
  return NextResponse.json(
    {
      ok: true,
      siteName: SITE_NAME,
      settings: await readSettings(true),
      connected: [
        { name: "Database and Google sign-in", isOn: has("SUPABASE_SERVICE_ROLE_KEY"), missing: "SUPABASE_SERVICE_ROLE_KEY" },
        { name: "Email service (Resend)", isOn: has("RESEND_API_KEY", "EMAIL_FROM_ADDRESS"), missing: "RESEND_API_KEY and EMAIL_FROM_ADDRESS" },
        { name: "Online payments (Cashfree)", isOn: getGateway(DEFAULT_GATEWAY).isReady(), missing: "CASHFREE_APP_ID and CASHFREE_SECRET_KEY" },
        { name: "Real money in online payments", isOn: process.env.FESTRA_ALLOW_LIVE_FEES === "true", missing: "FESTRA_ALLOW_LIVE_FEES" },
        { name: "Daily jobs", isOn: has("CRON_SECRET"), missing: "CRON_SECRET" },
      ],
      warnings: process.env.FESTRA_ALLOW_TEST_CHECKOUT === "true" ? ["Test checkout for organiser plans is on. Turn FESTRA_ALLOW_TEST_CHECKOUT off before you sell plans."] : [],
    },
    { headers: NO_STORE }
  );
});
