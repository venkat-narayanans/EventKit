"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import dynamic from "next/dynamic";
import {
  useStore,
  pushWorkspaceToServer,
  fetchPortalEventsFromServer,
  fetchOrganizerWorkspaceFromServer,
} from "@/lib/store";
import { parseAppLocation, pushAppUrl } from "@/lib/navigation";
import { Event } from "@/types";
import { Header } from "@/components/Header";
import { LandingPage } from "@/components/landing/LandingPage";

const CreateEventModal = dynamic(
  () => import("@/components/organizer/CreateEventModal").then((m) => m.CreateEventModal),
  { ssr: false }
);
const EventRegistrationQrModal = dynamic(
  () =>
    import("@/components/organizer/EventRegistrationQrModal").then(
      (m) => m.EventRegistrationQrModal
    ),
  { ssr: false }
);
const EventsManager = dynamic(
  () => import("@/components/organizer/EventsManager").then((m) => m.EventsManager),
  { ssr: false }
);
const GateScannerPage = dynamic(
  () => import("@/components/organizer/GateScannerPage").then((m) => m.GateScannerPage),
  { ssr: false }
);
const SubmissionsManager = dynamic(
  () => import("@/components/organizer/SubmissionsManager").then((m) => m.SubmissionsManager),
  { ssr: false }
);
const JudgingRubricsStudio = dynamic(
  () => import("@/components/organizer/JudgingRubricsStudio").then((m) => m.JudgingRubricsStudio),
  { ssr: false }
);
const LeaderboardManager = dynamic(
  () => import("@/components/organizer/LeaderboardManager").then((m) => m.LeaderboardManager),
  { ssr: false }
);
const CertificateDesigner = dynamic(
  () => import("@/components/organizer/CertificateDesigner").then((m) => m.CertificateDesigner),
  { ssr: false }
);
const ComplianceDossier = dynamic(
  () => import("@/components/organizer/ComplianceDossier").then((m) => m.ComplianceDossier),
  { ssr: false }
);
const StudentPortal = dynamic(
  () => import("@/components/portal/StudentPortal").then((m) => m.StudentPortal),
  { ssr: false }
);
const PaymentGateScreen = dynamic(
  () =>
    import("@/components/organizer/PaymentGateScreen").then(
      (m) => m.PaymentGateScreen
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
  } = useStore();
  const [isEventModalOpen, setIsEventModalOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<Event | null>(null);
  const [isQrModalOpen, setIsQrModalOpen] = useState(false);
  const [qrInitialEventId, setQrInitialEventId] = useState<string | null>(null);

  const prevViewModeRef = useRef(viewMode);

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
    window.addEventListener("popstate", applyBrowserUrl);
    return () => {
      window.removeEventListener("popstate", applyBrowserUrl);
    };
  }, [applyBrowserUrl]);

  // Keep events, registrations & attendance synchronized across PC and mobile devices
  useEffect(() => {
    if (viewMode === "portal") {
      void fetchPortalEventsFromServer();
      return;
    }

    if (
      viewMode === "dashboard" &&
      currentUser?.subscriptionStatus === "verified"
    ) {
      let active = true;
      void (async () => {
        await pushWorkspaceToServer();
        if (active) {
          await fetchOrganizerWorkspaceFromServer(currentUser.id);
        }
      })();
      return () => {
        active = false;
      };
    }
  }, [viewMode, activeSection, currentUser?.id, currentUser?.subscriptionStatus]);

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
    setEditingEvent(null);
    setIsEventModalOpen(true);
  };

  const openEditEvent = (ev: Event) => {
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
    currentUser.subscriptionStatus !== "verified"
  ) {
    return <PaymentGateScreen />;
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col font-sans">
      <Header
        onOpenCreateEvent={openCreateEvent}
        onOpenQrModal={() => openQrModal()}
      />

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-4">
        {viewMode === "portal" ? (
          <StudentPortal />
        ) : (
          <>
            {activeSection === "events" && (
              <EventsManager
                onOpenCreate={openCreateEvent}
                onEditEvent={openEditEvent}
                onOpenQrModal={openQrModal}
              />
            )}
            {activeSection === "scanner" && <GateScannerPage />}
            {activeSection === "submissions" && <SubmissionsManager />}
            {activeSection === "judging" && <JudgingRubricsStudio />}
            {activeSection === "leaderboard" && <LeaderboardManager />}
            {activeSection === "certificates" && <CertificateDesigner />}
            {activeSection === "compliance" && <ComplianceDossier />}
          </>
        )}
      </main>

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
