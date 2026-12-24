/** What the screens need to know about the payment gateway. Safe for the browser. */
export type GatewayId = "razorpay";
export type GatewayMode = "test" | "live";

export interface GatewayInfo {
  id: GatewayId;
  name: string;
  dashboardUrl: string;
  keyPrefix: Record<GatewayMode, string>;
  /** Published charge for UPI and cards in India, before GST. */
  chargePercent: number;
}

export const GATEWAYS: Record<GatewayId, GatewayInfo> = {
  razorpay: {
    id: "razorpay",
    name: "Razorpay",
    dashboardUrl: "https://dashboard.razorpay.com",
    keyPrefix: { test: "rzp_test_", live: "rzp_live_" },
    chargePercent: 2,
  },
};

export const DEFAULT_GATEWAY: GatewayId = "razorpay";

export const isGatewayId = (value: unknown): value is GatewayId =>
  typeof value === "string" && Object.prototype.hasOwnProperty.call(GATEWAYS, value);
