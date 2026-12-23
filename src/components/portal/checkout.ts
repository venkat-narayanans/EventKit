import type { GatewayId } from "@/lib/gateways/info";

/** The payment window of each gateway. Everything else about paying is the same. */
export interface CheckoutDetails {
  gateway: GatewayId;
  keyId: string;
  orderId: string;
  session?: string;
  amountPaise: number;
  mode: "test" | "live";
}
export interface CheckoutAnswer {
  orderId: string;
  paymentId: string;
  signature: string;
}
export interface CheckoutContext {
  title: string;
  note: string;
  name: string;
  email: string;
  onPaid: (answer: CheckoutAnswer) => void;
  onClosed: () => void;
}

interface CheckoutWindow {
  script: string;
  open: (details: CheckoutDetails, context: CheckoutContext) => void;
}

type RazorpayWindow = Window & {
  Razorpay?: new (options: Record<string, unknown>) => { open: () => void };
};

const WINDOWS: Record<GatewayId, CheckoutWindow> = {
  razorpay: {
    script: "https://checkout.razorpay.com/v1/checkout.js",
    open: (details, context) => {
      const Razorpay = (window as RazorpayWindow).Razorpay;
      if (!Razorpay) throw new Error("The payment window did not load. Please try again.");
      new Razorpay({
        key: details.keyId,
        order_id: details.orderId,
        amount: details.amountPaise,
        currency: "INR",
        name: context.title,
        description: context.note,
        prefill: { name: context.name, email: context.email },
        theme: { color: "#132126" },
        handler: (r: Record<string, string>) =>
          context.onPaid({
            orderId: r.razorpay_order_id,
            paymentId: r.razorpay_payment_id,
            signature: r.razorpay_signature,
          }),
        modal: { confirm_close: true, ondismiss: context.onClosed },
      }).open();
    },
  },
};

const loading = new Map<GatewayId, Promise<void>>();

export function loadCheckout(gateway: GatewayId): Promise<void> {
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

export const openCheckout = (details: CheckoutDetails, context: CheckoutContext): void =>
  WINDOWS[details.gateway].open(details, context);
