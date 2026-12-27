import type { GatewayId } from "./info";
import { razorpay } from "./razorpay";
import type { Gateway } from "./types";
import { place } from "../place";

/** Server only. */
const ALL: Record<GatewayId, Gateway> = { razorpay };

export const getGateway = (id: GatewayId): Gateway => ALL[id];

/** Real money stays off until the site owner turns it on. */
export const realPaymentsAllowed = () => process.env.FESTRA_ALLOW_LIVE_FEES === "true";

/** A test payment opens a real pass, so the live site takes real payments or none at all. */
export const onlineFeesAvailable = () => realPaymentsAllowed() || place() !== "production";
