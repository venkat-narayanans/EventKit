import { NextResponse } from "next/server";
import { FROM_HOME } from "@/lib/portalScope";
import { SITE_NAME, SITE_DESCRIPTION } from "@/lib/seo";

export const dynamic = "force-dynamic";

/**
 * The web app manifest. An installed iPhone app does not share storage with Safari,
 * so the address it opens has to carry the college whose poster was scanned.
 */
export function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const start = new URLSearchParams({ view: "portal" });
  const org = params.get("org");
  const event = params.get("event");
  if (org) start.set("org", org.slice(0, 40));
  else if (event) start.set("event", event.slice(0, 120));
  start.set("from", FROM_HOME);
  const isPortal = Boolean(org || event || params.get("view") === "portal");

  return NextResponse.json(
    {
      // The same app whichever poster it was installed from.
      id: "/",
      name: SITE_NAME,
      short_name: "Feriapass",
      description: SITE_DESCRIPTION,
      start_url: isPortal ? `/?${start}` : "/",
      scope: "/",
      display: "standalone",
      background_color: "#ffb81f",
      theme_color: "#ffb81f",
      orientation: "portrait-primary",
      icons: [
        { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
        { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
        { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      ],
    },
    {
      headers: {
        "Content-Type": "application/manifest+json",
        "Cache-Control": "public, max-age=3600",
      },
    }
  );
}
