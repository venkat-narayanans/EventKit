import jsQR from "jsqr";

/**
 * Decodes a QR code from an active HTMLVideoElement frame using canvas pixel
 * extraction + jsQR, working across iOS Safari, Android Chrome, Firefox, and Edge.
 */
export function decodeQrFromVideoFrame(
  video: HTMLVideoElement,
  canvas: HTMLCanvasElement
): string | null {
  if (video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
    return null;
  }

  const maxDim = 720;
  const scale = Math.min(1, maxDim / Math.max(video.videoWidth, video.videoHeight));
  const width = Math.max(1, Math.round(video.videoWidth * scale));
  const height = Math.max(1, Math.round(video.videoHeight * scale));

  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;

  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;

  ctx.drawImage(video, 0, 0, width, height);
  const imageData = ctx.getImageData(0, 0, width, height);
  const decoded = jsQR(imageData.data, width, height, {
    inversionAttempts: "attemptBoth",
  });

  return decoded?.data ? decoded.data.trim() : null;
}

async function decodeQrFromImageSrc(src: string, errorLabel: string): Promise<string | null> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(errorLabel));
    image.src = src;
  });

  const maxDim = 1200;
  const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
  const width = Math.max(1, Math.round(img.width * scale));
  const height = Math.max(1, Math.round(img.height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;

  ctx.drawImage(img, 0, 0, width, height);
  const imageData = ctx.getImageData(0, 0, width, height);
  const decoded = jsQR(imageData.data, width, height, {
    inversionAttempts: "attemptBoth",
  });

  return decoded?.data ? decoded.data.trim() : null;
}

/**
 * Decodes a QR code from an image Data URL (e.g., Capacitor native Camera photo).
 */
export async function decodeQrFromImageDataUrl(dataUrl: string): Promise<string | null> {
  if (typeof window === "undefined" || !dataUrl) return null;
  return decodeQrFromImageSrc(dataUrl, "Could not decode camera photo");
}

/**
 * Decodes a QR code from a user-selected photo or screenshot file.
 */
export async function decodeQrFromImageFile(file: File): Promise<string | null> {
  if (typeof window === "undefined") return null;

  const objectUrl = URL.createObjectURL(file);
  try {
    return await decodeQrFromImageSrc(objectUrl, "Could not load selected image");
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
