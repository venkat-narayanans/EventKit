import { NextResponse } from "next/server";
import { isSupabaseServerConfigured } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export async function GET() {
  const supabaseEnabled = isSupabaseServerConfigured();
  const paymentsEnabled = Boolean(
    process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET
  );
  const emailEnabled = Boolean(process.env.RESEND_API_KEY);

  return NextResponse.json({
    ok: true,
    service: "festra",
    mode: supabaseEnabled ? "cloud-synced" : "local-first",
    capabilities: {
      supabaseAuth: supabaseEnabled,
      razorpayBilling: paymentsEnabled,
      transactionalEmail: emailEnabled,
      offlineQrVerification: true,
      indexedDbPersistence: true,
    },
    timestamp: new Date().toISOString(),
  });
}
