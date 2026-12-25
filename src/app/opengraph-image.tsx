import { renderFestraOgImage } from "@/lib/og";

export const runtime = "edge";
export const alt = "Feztra: one pass runs the whole fest";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return renderFestraOgImage();
}
