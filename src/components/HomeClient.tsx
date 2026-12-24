"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import dynamic from "next/dynamic";
import {
  useStore,
  pushWorkspaceToServer,
  fetchOrganizerWorkspaceFromServer,
  canSyncWithServer,
} from "@/lib/store";
import { parseAppLocation, pushAppUrl } from "@/lib/navigation";
import { loadLocalStationState } from "@/lib/stationMode";
import {
  getAllowedSections,
  getDefaultSectionForUser,
  hasPermission,
} from "@/lib/permissions";
import { initNativeShellListeners } from "@/lib/mobileNative";
import { Event } from "@/types";
import { Header } from "@/components/Header";
import { SyncNoticeBanner } from "@/components/SyncNoticeBanner";
import { OrganizerSideNav } from "@/components/organizer/OrganizerSideNav";
import { QuickFind } from "@/components/organizer/QuickFind";
import { LandingPage } from "@/components/landing/LandingPage";
import { CreateEventModal } from "@/components/organizer/CreateEventModal";
import { EventRegistrationQrModal } from "@/components/organizer/EventRegistrationQrModal";

const PageLoading = () => (
  <p role="status" className="py-10 text-base text-slate-600">
    Loading page
  </p>
);

const EventsManager = dynamic(
  () => import("@/components/organizer/EventsManager").then((m) => m.EventsManager),
  { ssr: false, loading: PageLoading }
);
const GateScannerPage = dynamic(
  () => import("@/components/organizer/GateScannerPage").then((m) => m.GateScannerPage),
  { ssr: false, loading: PageLoading }
);
const SubmissionsManager = dynamic(
  () => import("@/components/organizer/SubmissionsManager").then((m) => m.SubmissionsManager),
  { ssr: false, loading: PageLoading }
);
const MentorQueueManager = dynamic(
  () => import("@/components/organizer/MentorQueueManager").then((m) => m.MentorQueueManager),
  { ssr: false, loading: PageLoading }
);
const SponsorAlertsManager = dynamic(
  () => import("@/components/organizer/SponsorAlertsManager").then((m) => m.SponsorAlertsManager),
  { ssr: false, loading: PageLoading }
);
const JudgingRubricsStudio = dynamic(
  () => import("@/components/organizer/JudgingRubricsStudio").then((m) => m.JudgingRubricsStudio),
  { ssr: false, loading: PageLoading }
);
const LeaderboardManager = dynamic(
  () => import("@/components/organizer/LeaderboardManager").then((m) => m.LeaderboardManager),
  { ssr: false, loading: PageLoading }
);
const CertificateDesigner = dynamic(
  () => import("@/components/organizer/CertificateDesigner").then((m) => m.CertificateDesigner),
  { ssr: false, loading: PageLoading }
);
const ComplianceDossier = dynamic(
  () => import("@/components/organizer/ComplianceDossier").then((m) => m.ComplianceDossier),
  { ssr: false, loading: PageLoading }
);
const VolunteersManager = dynamic(
  () => import("@/components/organizer/VolunteersManager").then((m) => m.VolunteersManager),
  { ssr: false, loading: PageLoading }
);
const MessagesPage = dynamic(
  () => import("@/components/organizer/MessagesPage").then((m) => m.MessagesPage),
  { ssr: false }
);
const PaymentsPage = dynamic(
  () => import("@/components/organizer/PaymentsPage").then((m) => m.PaymentsPage),
  { ssr: false }
);
const AccountPage = dynamic(
  () => import("@/components/organizer/AccountPage").then((m) => m.AccountPage),
  { ssr: false, loading: PageLoading }
);
const StudentPortal = dynamic(
  () => import("@/components/portal/StudentPortal").then((m) => m.StudentPortal),
  { ssr: false, loading: PageLoading }
);
const OrganizerAccountSetupScreen = dynamic(
  () =>
    import("@/components/organizer/OrganizerAccountSetupScreen").then(
      (m) => m.OrganizerAccountSetupScreen
    ),
  { ssr: false }
);

interface HomeClientProps {
  initialView?: string;
  initialEventId?: string;
}

export const HomeClient: React.FC<HomeClientProps> = ({
  initialView,
  initialEventId,
}) => {
  const {
    viewMode,
    setViewMode,
    activeSection,
    setActiveSection,
    setSelectedEventId,
    currentUser,
    setOrganizerSession,
    currentParticipant,
    setParticipantSession,
  } = useStore();
  const [isEventModalOpen, setIsEventModalOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<Event | null>(null);
  const [isQrModalOpen, setIsQrModalOpen] = useState(false);
  const [qrInitialEventId, setQrInitialEventId] = useState<string | null>(null);

  const prevViewModeRef = useRef(viewMode);
  const sessionSyncedRef = useRef(false);

  const applyBrowserUrl = useCallback(() => {
    if (typeof window === "undefined") return;
    const parsed = parseAppLocation(
      window.location.pathname,
      window.location.search,
      initialView,
      initialEventId
    );
    setViewMode(parsed.viewMode);
    setActiveSection(parsed.activeSection);
    if (parsed.eventId) {
      setSelectedEventId(parsed.eventId);
    }
  }, [initialView, initialEventId, setViewMode, setActiveSection, setSelectedEventId]);

  useEffect(() => {
    applyBrowserUrl();
    const cleanupNative = initNativeShellListeners();
    const handleOnlineFlush = () => {
      const store = useStore.getState();
      if (store.offlineScanQueue.length > 0) {
        store.syncOfflineScanQueue();
      }
      if (store.offlineWorkspaceOps.length > 0) {
        void store.syncOfflineWorkspaceOps();
      }
    };
    window.addEventListener("popstate", applyBrowserUrl);
    window.addEventListener("online", handleOnlineFlush);
    // "online" does not fire when the app opens with a connection, or after a server
    // problem, so saved changes are also sent now and then.
    const flushTimer = canSyncWithServer()
      ? window.setInterval(() => {
          if (navigator.onLine !== false) handleOnlineFlush();
        }, 20_000)
      : undefined;
    if (canSyncWithServer() && navigator.onLine !== false) handleOnlineFlush();
    return () => {
      cleanupNative();
      window.clearInterval(flushTimer);
      window.removeEventListener("popstate", applyBrowserUrl);
      window.removeEventListener("online", handleOnlineFlush);
    };
  }, [applyBrowserUrl]);

  // Hydrate authenticated Supabase / Google OAuth session on mount
  useEffect(() => {
    if (typeof window === "undefined" || sessionSyncedRef.current) return;
    if (typeof process !== "undefined" && process.env?.VITEST) return;
    sessionSyncedRef.current = true;

    const url = new URL(window.location.href);
    const oauthRole = url.searchParams.get("oauth");
    if (!oauthRole && currentUser && currentParticipant) return;

    const roleQuery =
      oauthRole === "participant" || oauthRole === "organizer"
        ? `?role=${oauthRole}`
        : "";

    void (async () => {
      try {
        const res = await fetch(`/api/auth/session${roleQuery}`, {
          cache: "no-store",
        });
        if (!res.ok) return;
        const data = await res.json();
        if (!data?.authenticated) return;

        if (data.role === "participant" && data.participant) {
          setParticipantSession(
            data.participant,
            data.teams || [],
            data.submissions || []
          );
          if (oauthRole === "participant") {
            setViewMode("portal");
          }
        } else if (data.role === "organizer" && data.organizer) {
          const parsedLoc = parseAppLocation(
            window.location.pathname,
            window.location.search,
            initialView,
            initialEventId
          );
          const shouldNavigate =
            oauthRole === "organizer" ||
            (!currentUser && parsedLoc.viewMode === "landing");
          setOrganizerSession(
            data.organizer,
            data.organizerWorkspace,
            shouldNavigate
          );
        }

        if (oauthRole) {
          url.searchParams.delete("oauth");
          window.history.replaceState({}, "", url.pathname + url.search);
        }
      } catch {
        // Non-fatal in offline mode
      }
    })();
  }, [
    currentUser,
    currentParticipant,
    initialView,
    initialEventId,
    setOrganizerSession,
    setParticipantSession,
    setViewMode,
  ]);

  const currentUserId = currentUser?.id;
  // Keep events, registrations, judging & attendance synchronized live across concurrent devices
  useEffect(() => {
    if (viewMode === "dashboard" && currentUserId) {
      let active = true;
      let offered = false;
      const syncNow = async () => {
        // Retried until it works once, for example after opening the app offline.
        if (!offered) offered = await pushWorkspaceToServer();
        if (active) {
          await fetchOrganizerWorkspaceFromServer(currentUserId);
        }
      };

      void syncNow();

      const handleFocusOrVisible = () => {
        if (document.visibilityState === "visible") {
          void syncNow();
        }
      };
      const intervalId = window.setInterval(() => {
        if (document.visibilityState === "visible") {
          void syncNow();
        }
      }, 8000);

      window.addEventListener("focus", handleFocusOrVisible);
      document.addEventListener("visibilitychange", handleFocusOrVisible);
      return () => {
        active = false;
        window.clearInterval(intervalId);
        window.removeEventListener("focus", handleFocusOrVisible);
        document.removeEventListener("visibilitychange", handleFocusOrVisible);
      };
    }
  }, [viewMode, currentUserId]);

  // Enforce per-device Station Mode AND Volunteer RBAC allowed sections
  useEffect(() => {
    if (viewMode !== "dashboard" || !currentUser) return;
    const enforcePermissions = () => {
      const station = loadLocalStationState();
      // Everyone may open their own account, but not on a device held by a PIN.
      if (activeSection === "account" && !station.locked) return;
      const allowed = getAllowedSections(currentUser, station.role);
      if (!allowed.includes(activeSection)) {
        const fallback = getDefaultSectionForUser(currentUser, station.role);
        setActiveSection(fallback);
        pushAppUrl({ view: "dashboard", section: fallback }, true);
      }
    };
    enforcePermissions();
    window.addEventListener("festra-station-change", enforcePermissions);
    return () => {
      window.removeEventListener("festra-station-change", enforcePermissions);
    };
  }, [viewMode, activeSection, currentUser, setActiveSection]);

  // Keep browser URL synchronized after explicit login/signup/logout transitions
  useEffect(() => {
    const prev = prevViewModeRef.current;
    prevViewModeRef.current = viewMode;
    if (typeof window === "undefined") return;

    if (prev !== viewMode) {
      const parsed = parseAppLocation(window.location.pathname, window.location.search);
      if (viewMode === "dashboard" && parsed.viewMode === "landing") {
        pushAppUrl({ view: "dashboard", section: activeSection });
      } else if (viewMode === "landing" && parsed.viewMode !== "landing") {
        pushAppUrl({ view: "landing" });
      }
    }
  }, [viewMode, activeSection]);

  const openCreateEvent = () => {
    const station = loadLocalStationState();
    if (!hasPermission(currentUser, "manage_events", station.role)) return;
    setEditingEvent(null);
    setIsEventModalOpen(true);
  };

  const openEditEvent = (ev: Event) => {
    const station = loadLocalStationState();
    if (!hasPermission(currentUser, "manage_events", station.role)) return;
    setEditingEvent(ev);
    setIsEventModalOpen(true);
  };

  const closeEventModal = () => {
    setIsEventModalOpen(false);
    setEditingEvent(null);
  };

  const openQrModal = (eventId?: string) => {
    setQrInitialEventId(eventId || null);
    setIsQrModalOpen(true);
  };

  const closeQrModal = () => {
    setIsQrModalOpen(false);
    setQrInitialEventId(null);
  };

  if (viewMode === "landing" || (viewMode === "dashboard" && !currentUser)) {
    return (
      <>
        <LandingPage />
        <SyncNoticeBanner />
        {isQrModalOpen && (
          <EventRegistrationQrModal
            isOpen={isQrModalOpen}
            onClose={closeQrModal}
            initialEventId={qrInitialEventId}
          />
        )}
      </>
    );
  }

  if (
    viewMode === "dashboard" &&
    currentUser &&
    currentUser.passwordConfigured === false
  ) {
    return <OrganizerAccountSetupScreen />;
  }

  if (viewMode === "portal") {
    return (
      <>
        <StudentPortal />
        <SyncNoticeBanner />
      </>
    );
  }

  return (
    <div
      className="workspace min-h-screen text-slate-900 flex flex-col font-sans print:min-h-0 print:bg-white">
      <Header
        onOpenCreateEvent={openCreateEvent}
        onOpenQrModal={() => openQrModal()}
      />

      <main className="flex-1 w-full print:max-w-none print:p-0 print:m-0">
          <div className="flex flex-col md:flex-row md:items-start print:block">
            <OrganizerSideNav onOpenCreateEvent={openCreateEvent} onOpenQrModal={() => openQrModal()} />
            <div className="min-w-0 flex-1 px-4 pb-16 pt-6 sm:px-8 md:pt-9 lg:px-12 print:p-0">
              <div key={activeSection} className="ws-page mx-auto max-w-6xl print:max-w-none">
              {activeSection === "events" && (
                <EventsManager
                  onOpenCreate={openCreateEvent}
                  onEditEvent={openEditEvent}
                  onOpenQrModal={openQrModal}
                />
              )}
              {activeSection === "scanner" && <GateScannerPage />}
              {activeSection === "submissions" && <SubmissionsManager />}
              {activeSection === "mentors" && <MentorQueueManager />}
              {activeSection === "judging" && <JudgingRubricsStudio />}
              {activeSection === "leaderboard" && <LeaderboardManager />}
              {activeSection === "certificates" && <CertificateDesigner />}
              {activeSection === "compliance" && <ComplianceDossier />}
              {activeSection === "sponsors" && <SponsorAlertsManager />}
              {activeSection === "volunteers" && <VolunteersManager />}
              {activeSection === "messages" && <MessagesPage />}
              {activeSection === "payments" && <PaymentsPage />}
              {activeSection === "account" && <AccountPage />}
              </div>
            </div>
          </div>
      </main>

      <SyncNoticeBanner />
      <QuickFind onOpenCreateEvent={openCreateEvent} onOpenQrModal={() => openQrModal()} />

      {isEventModalOpen && (
        <CreateEventModal
          isOpen={isEventModalOpen}
          onClose={closeEventModal}
          editingEvent={editingEvent}
        />
      )}

      {isQrModalOpen && (
        <EventRegistrationQrModal
          isOpen={isQrModalOpen}
          onClose={closeQrModal}
          initialEventId={qrInitialEventId}
        />
      )}
    </div>
  );
};
