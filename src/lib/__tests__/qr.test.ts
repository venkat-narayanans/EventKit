import { describe, it, expect } from "vitest";
import QRCode from "qrcode";
import {
  buildTicketQrPayload,
  verifyTicketQrPayload,
  buildCertificateVerifyUrl,
  buildQrSvgPaths,
} from "../qr";

describe("Event Registration QR Generation", () => {
  const origin = "https://festra.campus.edu";

  it("should generate valid PNG data URL for general fest registration", async () => {
    const generalUrl = `${origin}/?view=portal`;
    const dataUrl = await QRCode.toDataURL(generalUrl, {
      width: 400,
      margin: 2,
      color: { dark: "#0f172a", light: "#ffffff" },
      errorCorrectionLevel: "H",
    });

    expect(dataUrl).toBeDefined();
    expect(dataUrl.startsWith("data:image/png;base64,")).toBe(true);
    expect(dataUrl.length).toBeGreaterThan(100);
  });

  it("should generate valid PNG data URL for specific event track deep-link", async () => {
    const eventId = "hack-ai-2026";
    const trackUrl = `${origin}/?view=portal&event=${eventId}`;
    const dataUrl = await QRCode.toDataURL(trackUrl, {
      width: 800,
      margin: 2,
      errorCorrectionLevel: "H",
    });

    expect(dataUrl).toBeDefined();
    expect(dataUrl.startsWith("data:image/png;base64,")).toBe(true);
  });

  it("should generate valid SVG vector string for banner printing", async () => {
    const eventId = "paper-symposium-2026";
    const trackUrl = `${origin}/?view=portal&event=${eventId}`;
    const svgString = await QRCode.toString(trackUrl, {
      type: "svg",
      margin: 2,
      color: { dark: "#0f172a", light: "#ffffff" },
      errorCorrectionLevel: "H",
    });

    expect(svgString).toBeDefined();
    expect(svgString.includes("<svg")).toBe(true);
    expect(svgString.includes("</svg>")).toBe(true);
    expect(svgString.includes("xmlns=\"http://www.w3.org/2000/svg\"")).toBe(true);
  });

  it("should correctly encode and roundtrip URL query parameters", () => {
    const eventId = "hack-ai-2026";
    const targetUrl = `http://localhost:3000/?view=portal&event=${eventId}`;
    const parsed = new URL(targetUrl);

    expect(parsed.searchParams.get("view")).toBe("portal");
    expect(parsed.searchParams.get("event")).toBe("hack-ai-2026");
  });

  it("should sign and verify offline admit ticket QR payloads", () => {
    const payload = buildTicketQrPayload("hack-ai-2026", "tm-1", "CF-TKT-6751");
    expect(payload.startsWith("FESTRA|TKT|hack-ai-2026|tm-1|CF-TKT-6751|")).toBe(true);

    const verified = verifyTicketQrPayload(payload);
    expect(verified.valid).toBe(true);
    expect(verified.eventId).toBe("hack-ai-2026");
    expect(verified.teamId).toBe("tm-1");
    expect(verified.ticketId).toBe("CF-TKT-6751");

    const tampered = verifyTicketQrPayload(payload.slice(0, -2) + "ZZ");
    expect(tampered.valid).toBe(false);
    expect(tampered.reason).toContain("signature");
  });

  it("should generate canonical certificate verification URL and synchronous SVG QR paths", () => {
    const url = buildCertificateVerifyUrl("FEST-2026-001", "https://festra.app");
    expect(url).toBe("https://festra.app/verify/FEST-2026-001");

    const { size, pathData } = buildQrSvgPaths(url);
    expect(size).toBeGreaterThanOrEqual(21);
    expect(pathData.startsWith("M")).toBe(true);
    expect(pathData.length).toBeGreaterThan(50);
  });
});
