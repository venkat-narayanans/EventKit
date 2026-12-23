import type { GatewayId } from "@/lib/gateways/info";

/** The payment window of the gateway. Everything else about paying is the same. */
export interface CheckoutRequest {
  gateway: GatewayId;
  session: string;
  mode: "test" | "live";
}

interface CheckoutWindow {
  script: string;
  /** Resolves to true when the student finished, false when the window was closed. */
  open: (request: CheckoutRequest) => Promise<boolean>;
}

type CashfreeWindow = Window & {
  Cashfree?: (options: { mode: "sandbox" | "production" }) => {
    checkout: (options: { paymentSessionId: string; redirectTarget: "_modal" }) => Promise<{
      error?: unknown;
      redirect?: boolean;
      paymentDetails?: unknown;
    }>;
  };
};

const WINDOWS: Record<GatewayId, CheckoutWindow> = {
  cashfree: {
    script: "https://sdk.cashfree.com/js/v3/cashfree.js",
    open: async ({ session, mode }) => {
      const Cashfree = (window as CashfreeWindow).Cashfree;
      if (!Cashfree) throw new Error("The payment window did not load. Please try again.");
      const result = await Cashfree({ mode: mode === "live" ? "production" : "sandbox" }).checkout({
        paymentSessionId: session,
        redirectTarget: "_modal",
      });
      return Boolean(result?.paymentDetails);
    },
  },
};

const loading = new Map<GatewayId, Promise<void>>();

function loadCheckout(gateway: GatewayId): Promise<void> {
  const known = loading.get(gateway);
  if (known) return known;
  const load = new Promise<void>((resolve, reject) => {
    const tag = document.createElement("script");
    tag.src = WINDOWS[gateway].script;
    tag.onload = () => resolve();
    tag.onerror = () => {
      tag.remove();
      loading.delete(gateway);
      reject(new Error("The payment window did not load. Check your internet and try again."));
    };
    document.head.appendChild(tag);
  });
  loading.set(gateway, load);
  return load;
}

export async function openCheckout(request: CheckoutRequest): Promise<boolean> {
  await loadCheckout(request.gateway);
  return WINDOWS[request.gateway].open(request);
}
