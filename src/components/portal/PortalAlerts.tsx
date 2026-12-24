"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { BellRing, X } from "lucide-react";
import {
  getReadAlertIds,
  getSeenAlertIds,
  markAlertsRead,
  markAlertsSeen,
  playSoftAlertChime,
  registerFestraServiceWorker,
  requestStudentNotificationPermission,
  showOsAlertNotification,
  subscribeToWebPush,
  type PushTopics,
} from "@/lib/appInstallAndAlerts";
import { triggerScanHaptic } from "@/lib/mobileNative";
import type { Event, EventAlert } from "@/types";
import { Blank, Notice, pbtn } from "./ui";

const CATEGORY_LABELS: Record<EventAlert["category"], string> = {
  meal_announcement: "Meals",
  phase_deadline: "Deadline",
  judging_callout: "Judging",
  general: "Notice",
};

const isTest = () => typeof process !== "undefined" && Boolean(process.env?.VITEST);

/** Alerts from organizers: which are new, and whether this phone may show them. */
export function usePortalAlerts(alerts: EventAlert[], topics: PushTopics) {
  const [readIds, setReadIds] = useState<Set<string>>(() => new Set());
  const [toast, setToast] = useState<EventAlert | null>(null);
  const [permission, setPermission] = useState<NotificationPermission | "unsupported">("default");
  const hydrated = useRef(false);
  const topicsKey = JSON.stringify(topics);

  useEffect(() => {
    setReadIds(getReadAlertIds());
    setPermission(typeof window.Notification === "undefined" ? "unsupported" : window.Notification.permission);
    if (!isTest()) void registerFestraServiceWorker();
  }, []);

  useEffect(() => {
    const wanted = JSON.parse(topicsKey) as PushTopics;
    if (permission === "granted" && (wanted.orgId || wanted.eventIds.length > 0)) {
      void subscribeToWebPush(wanted);
    }
  }, [permission, topicsKey]);

  useEffect(() => {
    if (alerts.length === 0 || isTest()) return;
    const seen = getSeenAlertIds();
    const unseen = alerts.filter((a) => !seen.has(a.id));
    const first = !hydrated.current;
    hydrated.current = true;
    if (unseen.length === 0) return;
    markAlertsSeen(unseen.map((a) => a.id));
    const latest = unseen[0];
    // On opening, only something from the last few minutes is still news.
    if (first && Date.now() - new Date(latest.createdAt).getTime() > 5 * 60_000) return;
    setToast(latest);
    if (first) return;
    playSoftAlertChime();
    void triggerScanHaptic("success");
    void showOsAlertNotification(latest);
  }, [alerts]);

  // It stays in the list, with a number on the tab, after the popup goes.
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 10_000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const markRead = (ids: string[]) => {
    setReadIds(new Set(markAlertsRead(ids)));
    setToast((t) => (t && ids.includes(t.id) ? null : t));
  };

  return {
    alerts,
    readIds,
    unread: alerts.filter((a) => !readIds.has(a.id)).length,
    toast,
    markRead,
    permission,
    turnOn: async () => setPermission(await requestStudentNotificationPermission(topics)),
  };
}

export type PortalAlerts = ReturnType<typeof usePortalAlerts>;

export const AlertToast: React.FC<{ state: PortalAlerts }> = ({ state: { toast, markRead } }) =>
  toast && (
    <div
      role="status"
      className="fixed inset-x-3 bottom-[calc(5.25rem+env(safe-area-inset-bottom))] z-50 lg:bottom-6 mx-auto flex max-w-md items-start gap-3 rounded-3xl bg-slate-900 p-4 text-white shadow-xl print:hidden"
    >
      <BellRing className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
      <div className="min-w-0 flex-1">
        <p className="text-base font-semibold">{toast.title}</p>
        <p className="text-sm text-slate-300">{toast.message}</p>
      </div>
      <button
        type="button"
        onClick={() => markRead([toast.id])}
        aria-label="Close alert"
        className="-m-2 flex h-11 w-11 shrink-0 items-center justify-center text-slate-300"
      >
        <X className="h-5 w-5" />
      </button>
    </div>
  );

interface AlertsPageProps {
  state: PortalAlerts;
  events: Event[];
  needsInstall: boolean;
  onInstall: () => void;
}

export const AlertsPage: React.FC<AlertsPageProps> = ({ state, events, needsInstall, onInstall }) => {
  const titles = useMemo(() => new Map(events.map((e) => [e.id, e.title])), [events]);
  const { alerts, readIds, unread, permission } = state;

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      {permission === "unsupported" && needsInstall && (
        <div className="space-y-3 rounded-3xl border border-slate-200 bg-white p-4">
          <p className="text-base">
            <strong className="font-semibold">Get alerts on your lock screen.</strong> On iPhone, add Feriapass to your home screen first.
          </p>
          <button type="button" onClick={onInstall} className={`${pbtn.brand} w-full`}>
            Show me how
          </button>
        </div>
      )}
      {permission === "default" && (
        <div className="space-y-3 rounded-3xl border border-slate-200 bg-white p-4">
          <p className="text-base">
            <strong className="font-semibold">Get alerts on your lock screen</strong> when lunch is ready, a deadline is close or judging calls your squad.
          </p>
          <button type="button" onClick={() => void state.turnOn()} className={`${pbtn.brand} w-full`}>
            Turn on alerts
          </button>
        </div>
      )}
      {permission === "denied" && (
        <Notice>Alerts are blocked for Feriapass. Allow notifications in your phone or browser settings. You can still read them here.</Notice>
      )}

      {alerts.length === 0 ? (
        <Blank title="No alerts yet" text="Messages from the organisers appear here." />
      ) : (
        <div>
          {unread > 0 && (
            <div className="mb-2 flex items-center justify-between">
              <p className="text-sm text-slate-600">{unread} new</p>
              <button
                type="button"
                onClick={() => state.markRead(alerts.map((a) => a.id))}
                className="-mr-2 min-h-11 px-2 text-sm font-semibold text-blue-700"
              >
                Mark read
              </button>
            </div>
          )}
          <ul className="divide-y divide-slate-200 rounded-3xl border border-slate-200 bg-white">
            {alerts.slice(0, 40).map((alert) => (
              <li key={alert.id} className="flex gap-3 p-4">
                <span
                  aria-hidden="true"
                  className={`mt-2 h-2.5 w-2.5 shrink-0 rounded-full ${readIds.has(alert.id) ? "bg-transparent" : "bg-amber-400"}`}
                />
                <div className="min-w-0">
                  <h2 className="text-base font-semibold">{alert.title}</h2>
                  <p className="text-base text-slate-700">{alert.message}</p>
                  <p className="mt-1 text-sm text-slate-600">
                    {CATEGORY_LABELS[alert.category] || "Notice"}
                    {titles.has(alert.eventId) && `, ${titles.get(alert.eventId)}`},{" "}
                    {new Date(alert.createdAt).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};
