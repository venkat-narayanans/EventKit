import type { GatewayId } from "./info";
import { razorpay } from "./razorpay";
import type { Gateway } from "./types";

/** Server only. */
const ALL: Record<GatewayId, Gateway> = { razorpay };

export const getGateway = (id: GatewayId): Gateway => ALL[id];

/** Real money stays off until the site owner turns it on. */
export const realPaymentsAllowed = () => process.env.FESTRA_ALLOW_LIVE_FEES === "true";
