export interface ImageCompressionOptions {
  maxWidth?: number;
  maxHeight?: number;
  quality?: number;
  mimeType?: "image/webp" | "image/jpeg";
}

export interface CompressedMediaResult {
  dataUrl: string;
  originalBytes: number;
  compressedBytes: number;
  savedPercent: number;
}

/**
 * Pure aspect-ratio preserving dimension scaler for client-side asset optimization.
 */
export function calculateScaledDimensions(
  width: number,
  height: number,
  maxWidth: number,
  maxHeight: number
): { width: number; height: number } {
  if (width <= 0 || height <= 0) {
    return { width: maxWidth, height: maxHeight };
  }
  const ratio = Math.min(1, maxWidth / width, maxHeight / height);
  return {
    width: Math.max(1, Math.round(width * ratio)),
    height: Math.max(1, Math.round(height * ratio)),
  };
}

function readRawDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(reader.error || new Error("File read failed"));
    reader.readAsDataURL(file);
  });
}

/**
 * Compresses an uploaded PNG/JPG/WebP image client-side using an offscreen canvas.
 * Shrinks multi-megabyte Canva/Figma exports by ~85-97% before saving to local storage.
 */
export async function compressImageFile(
  file: File,
  options: ImageCompressionOptions = {}
): Promise<CompressedMediaResult> {
  const {
    maxWidth = 1600,
    maxHeight = 1133,
    quality = 0.82,
    mimeType = "image/webp",
  } = options;

  const rawDataUrl = await readRawDataUrl(file);
  const originalBytes = file.size || rawDataUrl.length;

  // Keep SVG vector files untouched
  if (file.type === "image/svg+xml" || typeof document === "undefined") {
    return {
      dataUrl: rawDataUrl,
      originalBytes,
      compressedBytes: rawDataUrl.length,
      savedPercent: 0,
    };
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const dims = calculateScaledDimensions(
          img.naturalWidth || img.width,
          img.naturalHeight || img.height,
          maxWidth,
          maxHeight
        );
        const canvas = document.createElement("canvas");
        canvas.width = dims.width;
        canvas.height = dims.height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve({
            dataUrl: rawDataUrl,
            originalBytes,
            compressedBytes: rawDataUrl.length,
            savedPercent: 0,
          });
          return;
        }
        ctx.drawImage(img, 0, 0, dims.width, dims.height);
        const compressedUrl = canvas.toDataURL(mimeType, quality);

        // Use compressed version only if it is actually smaller (or preserves transparency nicely)
        const bestUrl =
          compressedUrl.startsWith("data:image/") &&
          compressedUrl.length < rawDataUrl.length
            ? compressedUrl
            : rawDataUrl;

        const compressedBytes = Math.round((bestUrl.length * 3) / 4);
        const savedPercent =
          originalBytes > 0
            ? Math.max(0, Math.round(((originalBytes - compressedBytes) / originalBytes) * 100))
            : 0;

        resolve({
          dataUrl: bestUrl,
          originalBytes,
          compressedBytes,
          savedPercent,
        });
      } catch {
        resolve({
          dataUrl: rawDataUrl,
          originalBytes,
          compressedBytes: rawDataUrl.length,
          savedPercent: 0,
        });
      }
    };
    img.onerror = () =>
      resolve({
        dataUrl: rawDataUrl,
        originalBytes,
        compressedBytes: rawDataUrl.length,
        savedPercent: 0,
      });
    img.src = rawDataUrl;
  });
}
