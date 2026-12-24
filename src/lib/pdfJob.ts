import { useSyncExternalStore } from "react";
import type { GeneratedCertificate } from "@/types";
import { CERT_CANVAS_HEIGHT, CERT_CANVAS_WIDTH, renderCertificateToPngDataUrl } from "./certificate";
import { saveOrShareGeneratedFile } from "./mobileNative";
import { buildPdf, type PdfPage } from "./pdf";

/** Makes one PDF of many certificates in the background, so other screens can be used meanwhile. */
export interface PdfJob {
  state: "idle" | "running" | "done" | "failed";
  done: number;
  total: number;
}

const IDLE: PdfJob = { state: "idle", done: 0, total: 0 };
let job = IDLE;
let isCancelled = false;
const listeners = new Set<() => void>();
const update = (next: PdfJob) => {
  job = next;
  listeners.forEach((l) => l());
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
export const usePdfJob = (): PdfJob => useSyncExternalStore(subscribe, () => job, () => IDLE);

export const cancelPdfJob = (): void => {
  isCancelled = true;
};

const SCALE = 2;
const bytesOf = (dataUrl: string): Uint8Array => Uint8Array.from(atob(dataUrl.slice(dataUrl.indexOf(",") + 1)), (c) => c.charCodeAt(0));

export async function startPdfJob(certificates: GeneratedCertificate[], filename: string): Promise<void> {
  if (job.state === "running" || certificates.length === 0) return;
  isCancelled = false;
  const total = certificates.length;
  update({ state: "running", done: 0, total });
  try {
    const pages: PdfPage[] = [];
    for (const cert of certificates) {
      const picture = await renderCertificateToPngDataUrl(cert.templateSnapshot, cert.recipient, cert.eventTitle, SCALE, "image/jpeg");
      pages.push({
        jpeg: bytesOf(picture),
        width: (cert.templateSnapshot.width || CERT_CANVAS_WIDTH) * SCALE,
        height: (cert.templateSnapshot.height || CERT_CANVAS_HEIGHT) * SCALE,
      });
      if (isCancelled) return update(IDLE);
      update({ state: "running", done: pages.length, total });
      // Lets the screen answer clicks between two certificates.
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    const blob = new Blob([buildPdf(pages) as BlobPart], { type: "application/pdf" });
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
    await saveOrShareGeneratedFile({ filename, dataUrl, mimeType: "application/pdf", shareTitle: filename });
    update({ state: "done", done: total, total });
  } catch {
    update({ state: "failed", done: job.done, total });
  }
}
