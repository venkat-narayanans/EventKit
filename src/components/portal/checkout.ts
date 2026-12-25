import type { GatewayId } from "@/lib/gateways/info";

/** The payment window of the gateway. Everything else about paying is the same. */
export interface CheckoutRequest {
  gateway: GatewayId;
  keyId: string;
  orderId: string;
  amountPaise: number;
  title: string;
  note: string;
  name: string;
  email: string;
}

interface CheckoutWindow {
  script: string;
  /** Resolves to true when the student finished, false when the window was closed. */
  open: (request: CheckoutRequest) => Promise<boolean>;
}

type RazorpayWindow = Window & {
  Razorpay?: new (options: Record<string, unknown>) => { open: () => void };
};

const WINDOWS: Record<GatewayId, CheckoutWindow> = {
  razorpay: {
    script: "https://checkout.razorpay.com/v1/checkout.js",
    open: (request) =>
      new Promise((resolve, reject) => {
        const Razorpay = (window as RazorpayWindow).Razorpay;
        if (!Razorpay) return reject(new Error("The payment window did not load. Please try again."));
        new Razorpay({
          key: request.keyId,
          order_id: request.orderId,
          amount: request.amountPaise,
          currency: "INR",
          name: request.title,
          description: request.note,
          prefill: { name: request.name, email: request.email },
          // Closes before the 30 minutes that a place is kept are over.
          timeout: 25 * 60,
          theme: { color: "#132126" },
          // What the window says is only a reason to ask our server, which asks Razorpay.
          handler: () => resolve(true),
          modal: { confirm_close: true, ondismiss: () => resolve(false) },
        }).open();
      }),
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
