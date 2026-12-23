/** What the screens need to know about each payment gateway. Safe for the browser. */
export type GatewayId = "razorpay";
export type GatewayMode = "test" | "live";

export interface GatewayInfo {
  id: GatewayId;
  name: string;
  dashboardUrl: string;
  /** How to find the two keys, one line per step after signing in. */
  keySteps: Record<GatewayMode, string[]>;
  idLabel: string;
  idPlaceholder: Record<GatewayMode, string>;
  secretLabel: string;
  /** Published charge for UPI and cards in India, before GST. */
  chargePercent: number;
  webhookSteps: string;
}

export const GATEWAYS: Record<GatewayId, GatewayInfo> = {
  razorpay: {
    id: "razorpay",
    name: "Razorpay",
    dashboardUrl: "https://dashboard.razorpay.com",
    keySteps: {
      test: ["Switch the dashboard to Test mode.", "Open Account & Settings, then API Keys, and generate a key."],
      live: ["Open Account & Settings, then API Keys, and generate a key."],
    },
    idLabel: "Key ID",
    idPlaceholder: { test: "rzp_test_", live: "rzp_live_" },
    secretLabel: "Key secret",
    chargePercent: 2,
    webhookSteps: "In Razorpay open Account & Settings, then Webhooks, add this address and tick payment.captured.",
  },
};

export const DEFAULT_GATEWAY: GatewayId = "razorpay";

export const isGatewayId = (value: unknown): value is GatewayId =>
  typeof value === "string" && Object.prototype.hasOwnProperty.call(GATEWAYS, value);
