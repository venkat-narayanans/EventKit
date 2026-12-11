import { Capacitor } from "@capacitor/core";
import { App as CapacitorApp } from "@capacitor/app";
import { Browser } from "@capacitor/browser";
import { Camera, CameraResultType, CameraSource } from "@capacitor/camera";
import { Directory, Encoding, Filesystem } from "@capacitor/filesystem";
import { Haptics, NotificationType } from "@capacitor/haptics";
import { Share } from "@capacitor/share";
import { SplashScreen } from "@capacitor/splash-screen";
import { StatusBar, Style } from "@capacitor/status-bar";

export function isNativeMobileApp(): boolean {
  try {
    return typeof window !== "undefined" && Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function getNativePlatform(): "ios" | "android" | "web" {
  try {
    const p = Capacitor.getPlatform();
    if (p === "ios" || p === "android") return p;
    return "web";
  } catch {
    return "web";
  }
}

export async function triggerScanHaptic(
  outcome: "success" | "warning" | "error"
): Promise<void> {
  if (!isNativeMobileApp()) return;
  try {
    const map: Record<typeof outcome, NotificationType> = {
      success: NotificationType.Success,
      warning: NotificationType.Warning,
      error: NotificationType.Error,
    };
    await Haptics.notification({ type: map[outcome] });
  } catch {
    // Best-effort haptics
  }
}

export async function ensureNativeCameraPermission(): Promise<boolean> {
  if (!isNativeMobileApp()) return true;
  try {
    const current = await Camera.checkPermissions();
    if (current.camera === "granted" || current.camera === "limited") {
      return true;
    }
    const requested = await Camera.requestPermissions({ permissions: ["camera"] });
    return requested.camera === "granted" || requested.camera === "limited";
  } catch {
    return false;
  }
}

export async function captureQrImageWithNativeCamera(): Promise<string | null> {
  if (!isNativeMobileApp()) return null;
  try {
    const photo = await Camera.getPhoto({
      resultType: CameraResultType.DataUrl,
      source: CameraSource.Camera,
      quality: 90,
      allowEditing: false,
    });
    return photo.dataUrl || null;
  } catch {
    return null;
  }
}

export async function openExternalUrlNatively(url: string): Promise<void> {
  if (typeof window === "undefined") return;
  if (isNativeMobileApp()) {
    await Browser.open({
      url,
      presentationStyle: "popover",
      toolbarColor: "#2563eb",
    });
    return;
  }
  window.open(url, "_blank", "noopener,noreferrer");
}

function triggerWebDownload(filename: string, href: string, revokeAfter = false): void {
  const link = document.createElement("a");
  link.href = href;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  if (revokeAfter) {
    URL.revokeObjectURL(href);
  }
}

export async function saveOrShareGeneratedFile(params: {
  filename: string;
  dataUrl?: string;
  textContent?: string;
  mimeType: string;
  shareTitle?: string;
}): Promise<void> {
  if (typeof window === "undefined") return;

  const { filename, dataUrl, textContent, mimeType, shareTitle } = params;

  if (isNativeMobileApp()) {
    try {
      const safeName = filename.replace(/[^a-zA-Z0-9._-]/g, "_");
      if (dataUrl) {
        const commaIdx = dataUrl.indexOf(",");
        const base64Data = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
        const written = await Filesystem.writeFile({
          path: safeName,
          data: base64Data,
          directory: Directory.Cache,
        });
        await Share.share({
          title: shareTitle || filename,
          url: written.uri,
          dialogTitle: shareTitle || "Save or Share File",
        });
        return;
      }

      if (typeof textContent === "string") {
        const written = await Filesystem.writeFile({
          path: safeName,
          data: textContent,
          directory: Directory.Cache,
          encoding: Encoding.UTF8,
        });
        await Share.share({
          title: shareTitle || filename,
          url: written.uri,
          dialogTitle: shareTitle || "Save or Share File",
        });
        return;
      }
    } catch {
      // Fall through cleanly to browser download fallback
    }
  }

  if (dataUrl) {
    triggerWebDownload(filename, dataUrl, false);
    return;
  }

  if (typeof textContent === "string") {
    const blob = new Blob([textContent], { type: mimeType });
    const url = URL.createObjectURL(blob);
    triggerWebDownload(filename, url, true);
  }
}

export function initNativeShellListeners(): () => void {
  if (!isNativeMobileApp()) return () => {};

  void StatusBar.setStyle({ style: Style.Dark }).catch(() => {});
  void SplashScreen.hide().catch(() => {});

  const urlHandlePromise = CapacitorApp.addListener("appUrlOpen", ({ url }) => {
    try {
      const parsed = new URL(url);
      if (parsed.protocol === "app.festra.campus:") {
        void Browser.close().catch(() => {});
        const routePart = `/${parsed.host}${parsed.pathname === "/" ? "" : parsed.pathname}`.replace(
          /\/+/g,
          "/"
        );
        window.location.assign(`${routePart}${parsed.search}`);
        return;
      }

      if (parsed.origin === window.location.origin) {
        window.location.assign(`${parsed.pathname}${parsed.search}`);
      }
    } catch {
      // Ignore malformed deep link
    }
  });

  const backHandlePromise = CapacitorApp.addListener("backButton", ({ canGoBack }) => {
    if (canGoBack && window.history.length > 1) {
      window.history.back();
    } else {
      void CapacitorApp.minimizeApp().catch(() => {});
    }
  });

  return () => {
    void urlHandlePromise.then((h) => h.remove()).catch(() => {});
    void backHandlePromise.then((h) => h.remove()).catch(() => {});
  };
}
