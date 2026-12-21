"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Bell,
  BellRing,
  Check,
  CheckCheck,
  Copy,
  Download,
  ExternalLink,
  Megaphone,
  MoreVertical,
  Share,
  Smartphone,
  Sparkles,
  X,
} from "lucide-react";
import type { Event, EventAlert } from "@/types";
import {
  BeforeInstallPromptEvent,
  clearEarlyCapturedInstallPrompt,
  detectDeviceEnvironment,
  getEarlyCapturedInstallPrompt,
  getReadAlertIds,
  getSeenAlertIds,
  getStoreDownloadLinks,
  markAlertsRead,
  markAlertsSeen,
  playSoftAlertChime,
  registerFestraServiceWorker,
  requestStudentNotificationPermission,
  showOsAlertNotification,
  subscribeToWebPush,
} from "@/lib/appInstallAndAlerts";
import { triggerScanHaptic } from "@/lib/mobileNative";

interface PortalAppAndAlertsBarProps {
  alerts: EventAlert[];
  events: Event[];
  enrolledEventIds: string[];
  activeEventId?: string | null;
}

const CATEGORY_LABELS: Record<EventAlert["category"], string> = {
  meal_announcement: "Meals & Catering",
  phase_deadline: "Submission Deadline",
  judging_callout: "Judging Callout",
  general: "Event Notice",
};

const CATEGORY_BADGE_CLASSES: Record<EventAlert["category"], string> = {
  meal_announcement: "bg-emerald-50 text-emerald-700 border-emerald-200",
  phase_deadline: "bg-amber-50 text-amber-800 border-amber-200",
  judging_callout: "bg-blue-50 text-blue-700 border-blue-200",
  general: "bg-slate-100 text-slate-700 border-slate-200",
};

export const PortalAppAndAlertsBar: React.FC<PortalAppAndAlertsBarProps> = ({
  alerts,
  events,
  enrolledEventIds,
  activeEventId,
}) => {
  const [mounted, setMounted] = useState(false);
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [installDismissed, setInstallDismissed] = useState(false);
  const [isInstallModalOpen, setIsInstallModalOpen] = useState(false);
  const [isUrlCopied, setIsUrlCopied] = useState(false);
  const [installFeedback, setInstallFeedback] = useState<string | null>(null);
  const [notifPermission, setNotifPermission] = useState<
    NotificationPermission | "unsupported"
  >("default");
  const [readIds, setReadIds] = useState<Set<string>>(() => new Set());
  const [liveToastAlert, setLiveToastAlert] = useState<EventAlert | null>(null);
  const [isAlertsExpanded, setIsAlertsExpanded] = useState(true);
  const didInitialHydrateSeenRef = useRef(false);

  const env = useMemo(
    () =>
      mounted
        ? detectDeviceEnvironment()
        : {
            isIos: false,
            isAndroid: false,
            isInAppBrowser: false,
            isMobile: false,
            isStandalone: false,
            isNative: false,
            supportsNotificationApi: false,
          },
    [mounted]
  );

  const storeLinks = useMemo(() => getStoreDownloadLinks(), []);

  useEffect(() => {
    setMounted(true);
    setReadIds(getReadAlertIds());

    const earlyPrompt = getEarlyCapturedInstallPrompt();
    if (earlyPrompt) {
      setDeferredPrompt(earlyPrompt);
    }

    if (typeof window !== "undefined") {
      if (typeof window.Notification !== "undefined") {
        setNotifPermission(window.Notification.permission);
        if (window.Notification.permission === "granted") {
          void subscribeToWebPush(activeEventId);
        }
      } else {
        setNotifPermission("unsupported");
      }
      if (typeof process === "undefined" || !process.env?.VITEST) {
        void registerFestraServiceWorker();
      }
    }

    const onBeforeInstallPrompt = (e: globalThis.Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const onEarlyReady = () => {
      const captured = getEarlyCapturedInstallPrompt();
      if (captured) setDeferredPrompt(captured);
    };
    const onAppInstalled = () => {
      clearEarlyCapturedInstallPrompt();
      setDeferredPrompt(null);
      setIsInstallModalOpen(false);
      setInstallFeedback("FESTRA app installed on your home screen!");
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstallPrompt);
    window.addEventListener("festra-install-ready", onEarlyReady);
    window.addEventListener("appinstalled", onAppInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstallPrompt);
      window.removeEventListener("festra-install-ready", onEarlyReady);
      window.removeEventListener("appinstalled", onAppInstalled);
    };
  }, [activeEventId]);

  const visibleAlerts = useMemo(() => {
    const enrolledSet = new Set(enrolledEventIds);
    const catalogSet = new Set(events.map((e) => e.id));
    const filtered = activeEventId
      ? alerts.filter((a) => a.eventId === activeEventId)
      : alerts.filter(
          (a) => enrolledSet.has(a.eventId) || catalogSet.has(a.eventId)
        );
    return [...filtered].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  }, [alerts, activeEventId, enrolledEventIds, events]);

  useEffect(() => {
    if (!mounted || visibleAlerts.length === 0) return;
    if (typeof process !== "undefined" && Boolean(process.env?.VITEST)) {
      return;
    }

    const seen = getSeenAlertIds();
    const unseen = visibleAlerts.filter((a) => !seen.has(a.id));

    if (!didInitialHydrateSeenRef.current) {
      didInitialHydrateSeenRef.current = true;
      if (unseen.length > 0) {
        markAlertsSeen(unseen.map((a) => a.id));
        const newestAgeMs = Date.now() - new Date(unseen[0].createdAt).getTime();
        if (newestAgeMs < 5 * 60_000) {
          setLiveToastAlert(unseen[0]);
        }
      }
      return;
    }

    if (unseen.length > 0) {
      markAlertsSeen(unseen.map((a) => a.id));
      const latest = unseen[0];
      setLiveToastAlert(latest);
      setIsAlertsExpanded(true);
      playSoftAlertChime();
      void triggerScanHaptic("success");
      void showOsAlertNotification(latest);
    }
  }, [mounted, visibleAlerts]);

  const unreadAlerts = useMemo(
    () => visibleAlerts.filter((a) => !readIds.has(a.id)),
    [visibleAlerts, readIds]
  );

  const handleInstallAppClick = async () => {
    setInstallFeedback(null);
    const activePrompt = deferredPrompt || getEarlyCapturedInstallPrompt();
    if (activePrompt) {
      try {
        await activePrompt.prompt();
        const choice = await activePrompt.userChoice;
        if (choice.outcome === "accepted") {
          clearEarlyCapturedInstallPrompt();
          setDeferredPrompt(null);
          setIsInstallModalOpen(false);
          setInstallFeedback("Installing FESTRA app on your device...");
          return;
        }
      } catch {
        // Show clear manual install modal below
      }
    }

    if (!env.isIos && (storeLinks.androidPlayUrl || storeLinks.androidApkUrl)) {
      window.open(
        storeLinks.androidPlayUrl || storeLinks.androidApkUrl,
        "_blank",
        "noopener,noreferrer"
      );
      return;
    }

    // Always open a clear guided modal when native prompt isn't directly available
    // (iOS Safari, in-app QR WebView, Incognito, Firefox, or previously dismissed prompt)
    setIsInstallModalOpen(true);
  };

  const handleCopyPortalUrl = async () => {
    if (typeof window === "undefined") return;
    try {
      await navigator.clipboard.writeText(window.location.href);
      setIsUrlCopied(true);
      setTimeout(() => setIsUrlCopied(false), 2500);
    } catch {
      // Ignore clipboard restrictions
    }
  };

  const handleEnableNotifications = async () => {
    const res = await requestStudentNotificationPermission(activeEventId);
    setNotifPermission(res);
    if (res === "granted") {
      setInstallFeedback(
        "Notifications active! Meal announcements, phase deadlines, and judging calls will alert your phone even when minimized."
      );
    } else if (res === "denied") {
      setInstallFeedback(
        "Browser notifications are blocked in site settings. You will still see all live alerts inside the Student Portal."
      );
    } else {
      setInstallFeedback(
        env.isIos
          ? "Add FESTRA to your iPhone Home Screen first (Share -> Add to Home Screen), then open from the icon to enable iOS push alerts."
          : "Notifications will appear live inside the portal banner above."
      );
    }
  };

  const handleMarkAllRead = () => {
    const updated = markAlertsRead(visibleAlerts.map((a) => a.id));
    setReadIds(new Set(updated));
    setLiveToastAlert(null);
  };

  const handleMarkOneRead = (id: string) => {
    const updated = markAlertsRead([id]);
    setReadIds(new Set(updated));
    if (liveToastAlert?.id === id) setLiveToastAlert(null);
  };

  const showInstallStrip = mounted && !env.isStandalone && !installDismissed;

  return (
    <div className="space-y-3">
      {/* GUIDED INSTALL MODAL WHEN BROWSER REQUIRES MANUAL SHARE/MENU TAP */}
      {isInstallModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4"
          onClick={() => setIsInstallModalOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-2xl space-y-4 text-left"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-700 text-white">
                  <Smartphone className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-[#0B1120]">
                    {env.isIos ? "Install on iPhone / iPad" : "Install FESTRA App"}
                  </h3>
                  <p className="text-xs text-slate-500">
                    Works offline + receives event floor notifications
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsInstallModalOpen(false)}
                aria-label="Close install instructions"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {env.isInAppBrowser && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 space-y-2">
                <p className="font-semibold">
                  You opened this QR inside an in-app viewer (such as WhatsApp, Instagram, or a scanner popup).
                </p>
                <p>
                  Tap the browser menu and select <strong>Open in {env.isIos ? "Safari" : "Chrome"}</strong> first, or copy the link below and open it in {env.isIos ? "Safari" : "Chrome"}.
                </p>
                <button
                  type="button"
                  onClick={() => void handleCopyPortalUrl()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-white border border-amber-300 px-3 py-1.5 font-bold text-amber-900"
                >
                  {isUrlCopied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{isUrlCopied ? "Link Copied" : "Copy Portal Link"}</span>
                </button>
              </div>
            )}

            {env.isIos ? (
              <ol className="space-y-2.5 text-xs text-slate-700">
                <li className="flex items-start gap-2.5 rounded-xl bg-slate-50 border border-slate-200 p-3">
                  <span className="h-5 w-5 rounded-full bg-blue-700 text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                    1
                  </span>
                  <span>
                    In <strong>Safari</strong>, tap the{" "}
                    <span className="inline-flex items-center gap-1 font-bold text-blue-700">
                      <Share className="h-3.5 w-3.5" /> Share
                    </span>{" "}
                    button at the bottom or top bar.
                  </span>
                </li>
                <li className="flex items-start gap-2.5 rounded-xl bg-slate-50 border border-slate-200 p-3">
                  <span className="h-5 w-5 rounded-full bg-blue-700 text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                    2
                  </span>
                  <span>
                    Scroll down and tap <strong>Add to Home Screen</strong> &rarr; <strong>Add</strong>.
                  </span>
                </li>
                <li className="flex items-start gap-2.5 rounded-xl bg-slate-50 border border-slate-200 p-3">
                  <span className="h-5 w-5 rounded-full bg-emerald-600 text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                    3
                  </span>
                  <span>
                    Launch <strong>FESTRA</strong> from your Home Screen and tap <strong>Turn On Alerts</strong> to receive lunch &amp; deadline notifications.
                  </span>
                </li>
              </ol>
            ) : (
              <ol className="space-y-2.5 text-xs text-slate-700">
                <li className="flex items-start gap-2.5 rounded-xl bg-slate-50 border border-slate-200 p-3">
                  <span className="h-5 w-5 rounded-full bg-blue-700 text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                    1
                  </span>
                  <span>
                    In <strong>Chrome / Edge</strong>, tap the{" "}
                    <span className="inline-flex items-center gap-0.5 font-bold text-blue-700">
                      <MoreVertical className="h-3.5 w-3.5" /> Menu
                    </span>{" "}
                    (or the install icon in the address bar).
                  </span>
                </li>
                <li className="flex items-start gap-2.5 rounded-xl bg-slate-50 border border-slate-200 p-3">
                  <span className="h-5 w-5 rounded-full bg-emerald-600 text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                    2
                  </span>
                  <span>
                    Select <strong>Install app</strong> (or <strong>Add to Home screen</strong>). Note: Private/Incognito tabs disable app installation.
                  </span>
                </li>
              </ol>
            )}

            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={() => setIsInstallModalOpen(false)}
                className="rounded-xl bg-[#0B1120] px-4 py-2 text-xs font-bold text-white hover:bg-blue-700 transition"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* FLOATING LIVE ALERT TOAST WHEN NEW ALERT ARRIVES */}
      {liveToastAlert && (
        <div
          role="status"
          className="rounded-2xl border border-blue-600 bg-[#0B1120] text-white px-4 py-3 shadow-lg flex items-start justify-between gap-3 animate-in fade-in slide-in-from-top-2 duration-300"
        >
          <div className="flex items-start gap-3 min-w-0">
            <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white">
              <BellRing className="h-4 w-4" />
            </span>
            <div className="min-w-0 space-y-0.5">
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold text-blue-300">
                <span>Live Event Alert</span>
                <span>&middot;</span>
                <span>{CATEGORY_LABELS[liveToastAlert.category]}</span>
              </div>
              <div className="text-sm font-bold text-white">{liveToastAlert.title}</div>
              <p className="text-xs text-slate-300 leading-relaxed">{liveToastAlert.message}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => handleMarkOneRead(liveToastAlert.id)}
            aria-label="Dismiss alert toast"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white transition shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* MOBILE APP INSTALL & NOTIFICATION SETUP CARD */}
      {showInstallStrip && (
        <div className="rounded-2xl border border-blue-200 bg-gradient-to-r from-blue-50/90 via-white to-emerald-50/60 px-4 py-3.5 shadow-xs space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-700 text-white shadow-sm">
                <Smartphone className="h-5 w-5" />
              </div>
              <div className="min-w-0 space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-extrabold text-[#0B1120]">
                    Get the FESTRA Mobile App (iOS &amp; Android)
                  </span>
                  <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                    Instant Alerts + Offline QR Pass
                  </span>
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Install FESTRA directly onto your phone after scanning the registration QR to receive meal calls, phase deadlines, and gate passes offline.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void handleInstallAppClick()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-blue-700 px-3.5 py-2 text-xs font-bold text-white hover:bg-blue-800 transition shadow-xs"
              >
                <Download className="h-3.5 w-3.5" />
                <span>
                  {deferredPrompt
                    ? "Install App Now"
                    : env.isIos
                    ? "Install on iPhone / iPad"
                    : "Download / Install App"}
                </span>
              </button>

              {storeLinks.iosStoreUrl && (
                <a
                  href={storeLinks.iosStoreUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-800 hover:border-blue-300"
                >
                  <span>App Store</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}

              {(storeLinks.androidPlayUrl || storeLinks.androidApkUrl) && (
                <a
                  href={storeLinks.androidPlayUrl || storeLinks.androidApkUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-800 hover:border-blue-300"
                >
                  <span>{storeLinks.androidPlayUrl ? "Google Play" : "Android APK"}</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}

              {env.supportsNotificationApi && notifPermission !== "granted" && (
                <button
                  type="button"
                  onClick={() => void handleEnableNotifications()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-white px-3 py-2 text-xs font-bold text-blue-700 hover:bg-blue-50 transition"
                >
                  <Bell className="h-3.5 w-3.5" />
                  <span>Enable Push Alerts</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setInstallDismissed(true)}
                aria-label="Hide mobile install banner"
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {env.isIos && (
            <div className="rounded-xl border border-blue-100 bg-white/95 px-3.5 py-2.5 text-xs text-slate-700 flex flex-wrap items-center gap-2">
              <Sparkles className="h-3.5 w-3.5 text-blue-600 shrink-0" />
              <span>
                <strong>iPhone / iPad Safari:</strong> Tap{" "}
                <span className="inline-flex items-center gap-1 font-semibold text-blue-700">
                  <Share className="h-3 w-3" /> Share
                </span>{" "}
                &rarr; <strong>Add to Home Screen</strong> &rarr; open FESTRA from your home screen to enable push notifications.
              </span>
            </div>
          )}

          {installFeedback && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
              {installFeedback}
            </div>
          )}
        </div>
      )}

      {/* LIVE ANNOUNCEMENTS & NOTIFICATION INBOX */}
      {(visibleAlerts.length > 0 || (mounted && env.isStandalone)) && (
        <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setIsAlertsExpanded((v) => !v)}
              className="flex items-center gap-2 text-left"
            >
              <span
                className={`flex h-8 w-8 items-center justify-center rounded-xl border ${
                  unreadAlerts.length > 0
                    ? "bg-blue-700 border-blue-700 text-white"
                    : "bg-slate-50 border-slate-200 text-slate-700"
                }`}
              >
                <Megaphone className="h-4 w-4" />
              </span>
              <div>
                <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-[#0B1120]">
                  <span>Event Notifications &amp; Floor Updates</span>
                  {unreadAlerts.length > 0 && (
                    <span className="rounded-full bg-blue-700 px-2 py-0.5 text-[11px] font-bold text-white tabular-nums">
                      {unreadAlerts.length} New
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-slate-500">
                  Live organizer announcements for meals, phase deadlines &amp; judging rooms
                </div>
              </div>
            </button>

            <div className="flex flex-wrap items-center gap-2">
              {mounted && env.supportsNotificationApi && (
                <button
                  type="button"
                  onClick={() => void handleEnableNotifications()}
                  className={`inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                    notifPermission === "granted"
                      ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                      : "border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100"
                  }`}
                >
                  {notifPermission === "granted" ? (
                    <>
                      <Check className="h-3.5 w-3.5" />
                      <span>App Alerts Active</span>
                    </>
                  ) : (
                    <>
                      <Bell className="h-3.5 w-3.5" />
                      <span>Turn On Alerts</span>
                    </>
                  )}
                </button>
              )}

              {unreadAlerts.length > 0 && (
                <button
                  type="button"
                  onClick={handleMarkAllRead}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 transition"
                >
                  <CheckCheck className="h-3.5 w-3.5 text-emerald-600" />
                  <span>Mark Read</span>
                </button>
              )}
            </div>
          </div>

          {isAlertsExpanded && visibleAlerts.length > 0 && (
            <div className="grid gap-2.5 sm:grid-cols-2 border-t border-slate-100 pt-3">
              {visibleAlerts.slice(0, 6).map((alert) => {
                const isUnread = !readIds.has(alert.id);
                const ev = events.find((e) => e.id === alert.eventId);
                return (
                  <div
                    key={alert.id}
                    onClick={() => handleMarkOneRead(alert.id)}
                    className={`rounded-xl border p-3 text-xs space-y-1 transition cursor-pointer ${
                      isUnread
                        ? "border-blue-200 bg-blue-50/45 shadow-xs"
                        : "border-slate-200 bg-slate-50/60"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                          CATEGORY_BADGE_CLASSES[alert.category] ||
                          CATEGORY_BADGE_CLASSES.general
                        }`}
                      >
                        {CATEGORY_LABELS[alert.category] || "Event Notice"}
                      </span>
                      <span className="text-[11px] text-slate-500 tabular-nums">
                        {new Date(alert.createdAt).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                    </div>
                    <div className="font-bold text-[#0B1120] flex items-center gap-1.5">
                      {isUnread && (
                        <span className="h-2 w-2 rounded-full bg-blue-700 shrink-0" />
                      )}
                      <span>{alert.title}</span>
                    </div>
                    <p className="text-slate-600 leading-relaxed">{alert.message}</p>
                    {ev && !activeEventId && (
                      <div className="text-[11px] font-semibold text-blue-700 pt-0.5">
                        {ev.title}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {isAlertsExpanded && visibleAlerts.length === 0 && (
            <p className="text-xs text-slate-500 border-t border-slate-100 pt-2.5">
              No organizer broadcasts posted yet. Lunch announcements and phase reminders will appear here automatically.
            </p>
          )}
        </div>
      )}
    </div>
  );
};
