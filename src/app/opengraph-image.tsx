import { renderFestraOgImage } from "@/lib/og";

export const runtime = "edge";
export const alt =
  "Feriapass — The Operating System for College Hackathons & Tech Fests";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return renderFestraOgImage();
}
