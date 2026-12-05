"use client";

import React, { useState } from "react";
import { useStore } from "@/lib/store";
import { PLAN_CATALOG, PlanTier } from "@/lib/payments";
import { pushAppUrl } from "@/lib/navigation";
import {
  ShieldCheck,
  CreditCard,
  Check,
  Lock,
  LogOut,
  ArrowLeft,
  Loader2,
  AlertCircle,
} from "lucide-react";

interface RazorpaySuccessResponse {
  razorpay_payment_id: string;
  razorpay_order_id: string;
  razorpay_signature: string;
}

interface RazorpayOptions {
  key: string;
  amount: number;
  currency: string;
  name: string;
  description: string;
  order_id: string;
  prefill?: {
    name?: string;
    email?: string;
  };
  notes?: Record<string, string>;
  theme?: { color?: string };
  handler: (response: RazorpaySuccessResponse) => void;
  modal?: { ondismiss?: () => void };
}

declare global {
  interface Window {
    Razorpay?: new (options: RazorpayOptions) => { open: () => void };
  }
}

async function loadRazorpayScript(): Promise<boolean> {
  if (typeof window === "undefined") return false;
  if (window.Razorpay) return true;

  return new Promise((resolve) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://checkout.razorpay.com/v1/checkout.js"]'
    );
    if (existing) {
      existing.addEventListener("load", () => resolve(Boolean(window.Razorpay)), { once: true });
      existing.addEventListener("error", () => resolve(false), { once: true });
      return;
    }

    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.onload = () => resolve(Boolean(window.Razorpay));
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

interface PendingSandboxOrder {
  orderId: string;
  sandboxToken: string;
  amountPaise: number;
  currency: string;
  plan: PlanTier;
}

export const PaymentGateScreen: React.FC = () => {
  const {
    currentUser,
    updateAccountPlan,
    verifyAccountSubscription,
    setOrganizerSession,
    logout,
    setViewMode,
  } = useStore();

  const [selectedPlan, setSelectedPlan] = useState<PlanTier>(
    currentUser?.plan || "pro"
  );
  const [isProcessing, setIsProcessing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [sandboxOrder, setSandboxOrder] = useState<PendingSandboxOrder | null>(null);

  if (!currentUser) return null;

  const activeSpec = PLAN_CATALOG[selectedPlan];

  const handleSelectPlan = (tier: PlanTier) => {
    setSelectedPlan(tier);
    updateAccountPlan(tier);
    setErrorMsg(null);
  };

  const verifyPaymentWithServer = async (payload: {
    plan: PlanTier;
    razorpayOrderId: string;
    razorpayPaymentId?: string;
    razorpaySignature?: string;
    sandboxToken?: string;
  }) => {
    const verifyRes = await fetch("/api/payments/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...payload,
        organizerId: currentUser.id,
        email: currentUser.email,
      }),
    });

    const verifyJson = (await verifyRes.json()) as {
      ok?: boolean;
      verified?: boolean;
      orderId?: string;
      paymentId?: string;
      verifiedAt?: string;
      organizer?: Parameters<typeof setOrganizerSession>[0] | null;
      error?: string;
    };

    if (!verifyRes.ok || !verifyJson.verified) {
      throw new Error(verifyJson.error || "Payment signature verification failed.");
    }

    verifyAccountSubscription({
      plan: payload.plan,
      orderId: verifyJson.orderId || payload.razorpayOrderId,
      paymentId: verifyJson.paymentId || payload.razorpayPaymentId || "",
      paidAt: verifyJson.verifiedAt,
    });

    if (verifyJson.organizer) {
      setOrganizerSession(verifyJson.organizer, undefined, true);
    }
  };

  const handleStartCheckout = async () => {
    setIsProcessing(true);
    setErrorMsg(null);

    try {
      const checkoutRes = await fetch("/api/payments/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          plan: selectedPlan,
          email: currentUser.email,
          institution: currentUser.institution,
        }),
      });

      const checkoutData = (await checkoutRes.json()) as {
        ok?: boolean;
        mode?: "razorpay" | "sandbox";
        keyId?: string;
        orderId?: string;
        sandboxToken?: string;
        amountPaise?: number;
        currency?: string;
        error?: string;
      };

      if (!checkoutRes.ok || !checkoutData.ok || !checkoutData.orderId) {
        throw new Error(checkoutData.error || "Unable to initialize Razorpay order.");
      }

      if (checkoutData.mode === "razorpay" && checkoutData.keyId) {
        const loaded = await loadRazorpayScript();
        if (!loaded || !window.Razorpay) {
          throw new Error(
            "Unable to load Razorpay Checkout script. Please check your network connection."
          );
        }

        const rzp = new window.Razorpay({
          key: checkoutData.keyId,
          amount: checkoutData.amountPaise || activeSpec.amountPaise,
          currency: checkoutData.currency || "INR",
          name: "FESTRA",
          description: `${activeSpec.name} (${activeSpec.billingCycle})`,
          order_id: checkoutData.orderId,
          prefill: {
            name: currentUser.name,
            email: currentUser.email,
          },
          notes: {
            institution: currentUser.institution,
            plan: selectedPlan,
          },
          theme: { color: "#2563eb" },
          handler: async (response) => {
            try {
              setIsProcessing(true);
              await verifyPaymentWithServer({
                plan: selectedPlan,
                razorpayOrderId: response.razorpay_order_id,
                razorpayPaymentId: response.razorpay_payment_id,
                razorpaySignature: response.razorpay_signature,
              });
            } catch (err) {
              setErrorMsg(
                err instanceof Error ? err.message : "Payment verification failed."
              );
            } finally {
              setIsProcessing(false);
            }
          },
          modal: {
            ondismiss: () => {
              setIsProcessing(false);
            },
          },
        });

        rzp.open();
        return;
      }

      // Development / Staging Test Checkout when RAZORPAY_KEY_ID is not set in env
      setSandboxOrder({
        orderId: checkoutData.orderId,
        sandboxToken: checkoutData.sandboxToken || "",
        amountPaise: checkoutData.amountPaise || activeSpec.amountPaise,
        currency: checkoutData.currency || "INR",
        plan: selectedPlan,
      });
      setIsProcessing(false);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to initialize checkout."
      );
      setIsProcessing(false);
    }
  };

  const handleConfirmSandboxPayment = async () => {
    if (!sandboxOrder) return;
    setIsProcessing(true);
    setErrorMsg(null);
    try {
      await verifyPaymentWithServer({
        plan: sandboxOrder.plan,
        razorpayOrderId: sandboxOrder.orderId,
        razorpayPaymentId: `pay_sandbox_${Date.now()}`,
        sandboxToken: sandboxOrder.sandboxToken,
      });
      setSandboxOrder(null);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Test payment verification failed."
      );
    } finally {
      setIsProcessing(false);
    }
  };

  const planFeatures: Record<PlanTier, string[]> = {
    single: [
      "1 Event Track & Unlimited Squads",
      "Printable Registration QR Poster",
      "Mobile Gate Pass Scanner & Name List",
      "Bulk Verified Certificates + NAAC PDF",
    ],
    pro: [
      "Unlimited Events per Semester",
      "Multi-Judge Z-Score Calibration",
      "GitHub Commit Audit & Checkpoints",
      "Custom Certificate Designer & Email Dispatch",
    ],
    enterprise: [
      "Full University & Multi-Department Access",
      "Dedicated Institution Compliance Reports",
      "Priority Onboarding & SLA Support",
      "Unlimited Staff & Volunteer Coordinators",
    ],
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col font-sans">
      {/* Compact Billing Header */}
      <header className="sticky top-0 z-40 w-full apple-glass">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-gradient-to-b from-blue-500 to-blue-600 text-white font-fortnite text-lg shadow-sm">
              F
            </div>
            <span className="font-fortnite text-2xl tracking-wide text-slate-900 uppercase">
              FESTRA<span className="text-blue-600">.</span>
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setViewMode("landing");
                pushAppUrl({ view: "landing" });
              }}
              className="inline-flex items-center gap-1.5 rounded-full apple-glass-pill px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:text-slate-950 transition"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Home</span>
            </button>
            <button
              type="button"
              onClick={() => {
                logout();
                pushAppUrl({ view: "landing" });
              }}
              className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 transition"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Log Out</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Payment Gate Body */}
      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-8 sm:py-12 space-y-6">
        <div className="rounded-3xl border border-blue-100 bg-white p-6 sm:p-8 shadow-sm space-y-3">
          <div className="inline-flex items-center gap-2 rounded-full bg-amber-50 border border-amber-200 px-3 py-1 text-xs font-semibold text-amber-800">
            <Lock className="h-3.5 w-3.5 text-amber-600" />
            <span>Organizer Subscription Verification Required</span>
          </div>

          <h1 className="font-fortnite text-2xl sm:text-4xl text-blue-950 uppercase tracking-wide">
            Complete Payment to Unlock Your Organizer Workspace
          </h1>
          <p className="text-sm text-slate-600 max-w-2xl">
            Signed in as <strong className="text-slate-900">{currentUser.name}</strong> ({currentUser.email}) for{" "}
            <strong className="text-slate-900">{currentUser.institution}</strong>. Verify your plan payment via Razorpay to access event creation, QR pass generation, judging, and certificates.
          </p>
        </div>

        {/* Plan Selection Grid */}
        <div className="grid gap-4 md:grid-cols-3">
          {(Object.keys(PLAN_CATALOG) as PlanTier[]).map((tierKey) => {
            const spec = PLAN_CATALOG[tierKey];
            const isSelected = selectedPlan === tierKey;
            return (
              <button
                key={tierKey}
                type="button"
                onClick={() => handleSelectPlan(tierKey)}
                className={`text-left rounded-3xl border p-6 transition space-y-4 ${
                  isSelected
                    ? "border-blue-600 bg-blue-50/40 ring-2 ring-blue-600/20 shadow-md"
                    : "border-slate-200 bg-white hover:border-blue-300 shadow-sm"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold uppercase tracking-wider text-blue-600">
                      {spec.billingCycle}
                    </div>
                    <h2 className="font-fortnite text-xl text-blue-950 uppercase tracking-wide mt-0.5">
                      {spec.name}
                    </h2>
                  </div>
                  {isSelected && (
                    <span className="h-6 w-6 rounded-full bg-blue-600 text-white flex items-center justify-center shrink-0">
                      <Check className="h-3.5 w-3.5" />
                    </span>
                  )}
                </div>

                <div className="text-3xl font-extrabold text-slate-950">
                  {spec.displayPrice}
                </div>

                <ul className="space-y-2 text-xs text-slate-600 pt-2 border-t border-slate-100">
                  {planFeatures[tierKey].map((feat) => (
                    <li key={feat} className="flex items-start gap-2">
                      <Check className="h-3.5 w-3.5 text-emerald-600 shrink-0 mt-0.5" />
                      <span>{feat}</span>
                    </li>
                  ))}
                </ul>
              </button>
            );
          })}
        </div>

        {errorMsg && (
          <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 flex items-center gap-2">
            <AlertCircle className="h-4 w-4 text-rose-600 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Checkout Action Bar */}
        <div className="rounded-3xl border border-blue-200 bg-white p-6 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Selected Subscription
            </div>
            <div className="text-lg font-bold text-slate-950">
              {activeSpec.name} — {activeSpec.displayPrice} ({activeSpec.billingCycle})
            </div>
            <div className="text-xs text-slate-500 flex items-center gap-1.5">
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
              <span>HMAC-SHA256 verified via Razorpay before workspace access is granted.</span>
            </div>
          </div>

          <button
            type="button"
            onClick={handleStartCheckout}
            disabled={isProcessing}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-6 py-3.5 text-sm font-bold text-white hover:bg-blue-700 transition shadow-md shadow-blue-600/20 disabled:opacity-60 shrink-0"
          >
            {isProcessing ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <CreditCard className="h-4 w-4" />
            )}
            <span>Pay {activeSpec.displayPrice} &amp; Verify via Razorpay</span>
          </button>
        </div>

        {/* Non-production Local Test Checkout Confirmation Panel */}
        {sandboxOrder && (
          <div className="rounded-3xl border-2 border-blue-600 bg-white p-6 shadow-xl space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-blue-600">
                  Local Razorpay Test Mode
                </div>
                <h3 className="font-fortnite text-xl text-blue-950 uppercase tracking-wide">
                  Authorize Test Checkout Order
                </h3>
              </div>
              <span className="rounded-full bg-slate-100 px-3 py-1 font-mono text-xs font-semibold text-slate-700">
                {sandboxOrder.orderId}
              </span>
            </div>

            <p className="text-xs sm:text-sm text-slate-600">
              Test checkout mode is enabled for verification. Authorize this server-signed test order to verify the end-to-end payment flow before connecting live Razorpay credentials.
            </p>

            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setSandboxOrder(null)}
                disabled={isProcessing}
                className="rounded-xl border border-slate-200 px-4 py-2.5 text-xs sm:text-sm font-semibold text-slate-600 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmSandboxPayment}
                disabled={isProcessing}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-xs sm:text-sm font-bold text-white hover:bg-emerald-700 transition shadow-sm disabled:opacity-60"
              >
                {isProcessing ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <ShieldCheck className="h-4 w-4" />
                )}
                <span>Authorize &amp; Verify {activeSpec.displayPrice}</span>
              </button>
            </div>
          </div>
        )}
      </main>
    </div>
  );
};
