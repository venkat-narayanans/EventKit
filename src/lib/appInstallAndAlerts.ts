import type { EventAlert } from "@/types";
import { isNativeMobileApp } from "./mobileNative";

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

const SEEN_ALERTS_KEY = "festra-portal-seen-alerts";
const READ_ALERTS_KEY = "festra-portal-read-alerts";

export function detectDeviceEnvironment() {
  if (typeof window === "undefined") {
    return {
      isIos: false,
      isAndroid: false,
      isMobile: false,
      isStandalone: false,
      isNative: false,
      supportsNotificationApi: false,
    };
  }

  const ua = window.navigator.userAgent || "";
  const isIos =
    /iPad|iPhone|iPod/i.test(ua) ||
    (window.navigator.platform === "MacIntel" && window.navigator.maxTouchPoints > 1);
  const isAndroid = /Android/i.test(ua);
  const isNative = isNativeMobileApp();
  const isStandalone =
    isNative ||
    Boolean(window.matchMedia?.("(display-mode: standalone)")?.matches) ||
    Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone);
  const supportsNotificationApi = typeof window.Notification !== "undefined";

  return {
    isIos,
    isAndroid,
    isMobile: isIos || isAndroid || window.innerWidth < 768,
    isStandalone,
    isNative,
    supportsNotificationApi,
  };
}

export function getStoreDownloadLinks() {
  return {
    iosStoreUrl: process.env.NEXT_PUBLIC_IOS_APP_STORE_URL || "",
    androidPlayUrl: process.env.NEXT_PUBLIC_ANDROID_PLAY_URL || "",
    androidApkUrl: process.env.NEXT_PUBLIC_ANDROID_APK_URL || "",
  };
}

export async function registerFestraServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === "undefined" || !("serviceWorker" in window.navigator)) {
    return null;
  }
  try {
    const registration = await window.navigator.serviceWorker.register("/sw.js", {
      scope: "/",
    });
    return registration;
  } catch {
    return null;
  }
}

export async function requestStudentNotificationPermission(): Promise<
  NotificationPermission | "unsupported"
> {
  if (typeof window === "undefined" || typeof window.Notification === "undefined") {
    return "unsupported";
  }
  await registerFestraServiceWorker();
  if (window.Notification.permission === "granted") {
    return "granted";
  }
  try {
    const perm = await window.Notification.requestPermission();
    return perm;
  } catch {
    return "denied";
  }
}

export async function showOsAlertNotification(alert: EventAlert): Promise<boolean> {
  if (typeof window === "undefined" || typeof window.Notification === "undefined") {
    return false;
  }
  if (window.Notification.permission !== "granted") {
    return false;
  }

  const targetUrl = `/?view=portal&event=${encodeURIComponent(alert.eventId)}`;

  try {
    const reg = await registerFestraServiceWorker();
    if (reg && typeof reg.showNotification === "function") {
      await reg.showNotification(alert.title, {
        body: alert.message,
        icon: "/icon-192.png",
        badge: "/icon-192.png",
        tag: alert.id,
        data: { url: targetUrl },
      });
      return true;
    }

    const n = new window.Notification(alert.title, {
      body: alert.message,
      icon: "/icon-192.png",
      tag: alert.id,
    });
    n.onclick = () => {
      window.focus();
    };
    return true;
  } catch {
    return false;
  }
}

export function playSoftAlertChime(): void {
  if (typeof window === "undefined") return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(660, now);
    osc.frequency.setValueAtTime(880, now + 0.08);
    gain.gain.setValueAtTime(0.05, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.25);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.26);
  } catch {
    // Ignore autoplay restriction errors
  }
}

function readIdSet(key: string): Set<string> {
  if (typeof window === "undefined") return new Set();
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.filter((x) => typeof x === "string")) : new Set();
  } catch {
    return new Set();
  }
}

function writeIdSet(key: string, ids: Set<string>): void {
  if (typeof window === "undefined") return;
  try {
    const trimmed = Array.from(ids).slice(-200);
    window.localStorage.setItem(key, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota errors
  }
}

export function getSeenAlertIds(): Set<string> {
  return readIdSet(SEEN_ALERTS_KEY);
}

export function markAlertsSeen(ids: string[]): void {
  if (ids.length === 0) return;
  const current = readIdSet(SEEN_ALERTS_KEY);
  ids.forEach((id) => current.add(id));
  writeIdSet(SEEN_ALERTS_KEY, current);
}

export function getReadAlertIds(): Set<string> {
  return readIdSet(READ_ALERTS_KEY);
}

export function markAlertsRead(ids: string[]): Set<string> {
  const current = readIdSet(READ_ALERTS_KEY);
  ids.forEach((id) => current.add(id));
  writeIdSet(READ_ALERTS_KEY, current);
  return current;
}

export function formatPhaseDeadlineCountdown(deadlineIso?: string): {
  label: string;
  isUrgent: boolean;
  isExpired: boolean;
} | null {
  if (!deadlineIso) return null;
  const targetMs = new Date(deadlineIso).getTime();
  if (Number.isNaN(targetMs)) return null;

  const diffMs = targetMs - Date.now();
  if (diffMs <= 0) {
    return { label: "Deadline Passed", isUrgent: true, isExpired: true };
  }

  const totalMins = Math.floor(diffMs / 60_000);
  const days = Math.floor(totalMins / (60 * 24));
  const hours = Math.floor((totalMins % (60 * 24)) / 60);
  const mins = totalMins % 60;

  if (days >= 1) {
    return {
      label: `Due in ${days}d ${hours}h`,
      isUrgent: days === 1 && hours < 6,
      isExpired: false,
    };
  }
  if (hours >= 1) {
    return {
      label: `Due in ${hours}h ${mins}m`,
      isUrgent: hours < 2,
      isExpired: false,
    };
  }
  return {
    label: `Closing in ${Math.max(1, mins)}m`,
    isUrgent: true,
    isExpired: false,
  };
}
