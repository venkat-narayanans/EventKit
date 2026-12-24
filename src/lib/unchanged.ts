import crypto from "crypto";
import { NextResponse } from "next/server";
import { NO_STORE } from "./apiSession";

/**
 * Answers a screen that refreshes itself. Each answer has a version made from its content.
 * When the screen already holds that version, it gets a few bytes instead of everything.
 */
export function answerIfChanged(body: Record<string, unknown>, known: unknown): NextResponse {
  const json = JSON.stringify(body);
  const version = crypto.createHash("sha256").update(json).digest("base64url").slice(0, 24);
  const headers = { ...NO_STORE, "Content-Type": "application/json" };
  if (known === version) return new NextResponse(JSON.stringify({ ok: true, unchanged: true, version }), { headers });
  // The body is large, so it is not turned into text a second time.
  return new NextResponse(`${json.slice(0, -1)},"version":"${version}"}`, { headers });
}
