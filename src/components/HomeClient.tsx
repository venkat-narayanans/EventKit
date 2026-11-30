"use client";

import React, { useState, useEffect } from "react";
import dynamic from "next/dynamic";
import { useStore } from "@/lib/store";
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

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const viewParam = params.get("view") || initialView;
    const sectionParam = params.get("section");
    const eventParam = params.get("event") || initialEventId;
    const path = window.location.pathname.toLowerCase();

    if (viewParam === "portal" || path === "/portal") {
      setViewMode("portal");
    } else if (viewParam === "scanner" || path === "/scanner") {
      setViewMode("dashboard");
      setActiveSection("scanner");
    } else if (
      viewParam === "dashboard" ||
      path === "/dashboard" ||
      path === "/workspace" ||
      path === "/organizer"
    ) {
      setViewMode("dashboard");
      if (sectionParam === "scanner") {
        setActiveSection("scanner");
      }
    }

    if (eventParam) {
      setSelectedEventId(eventParam);
    }
  }, [initialView, initialEventId, setViewMode, setActiveSection, setSelectedEventId]);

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
