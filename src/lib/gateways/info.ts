/** What the screens need to know about the payment gateway. Safe for the browser. */
export type GatewayId = "cashfree";
export type GatewayMode = "test" | "live";

export interface GatewayInfo {
  id: GatewayId;
  name: string;
  /** Published charge for UPI and cards in India, with the fee for splitting, before GST. */
  chargePercent: number;
}

export const GATEWAYS: Record<GatewayId, GatewayInfo> = {
  // 1.95% for the payment and 0.2% to pay the college its share.
  cashfree: { id: "cashfree", name: "Cashfree", chargePercent: 2.15 },
};

export const DEFAULT_GATEWAY: GatewayId = "cashfree";

export const isGatewayId = (value: unknown): value is GatewayId =>
  typeof value === "string" && Object.prototype.hasOwnProperty.call(GATEWAYS, value);
