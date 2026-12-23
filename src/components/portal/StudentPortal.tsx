"use client";

import React, { useState, useEffect, useCallback, useMemo } from "react";
import {
  useStore,
  fetchPortalEventsFromServer,
  fetchStudentWorkspaceFromServer,
  getMyTeams,
  waitForRegistration,
  getEventPhases,
} from "@/lib/store";
import { pushAppUrl } from "@/lib/navigation";
import { Event, RegisteredTeam, TeamMember } from "@/types";
import {
  Calendar,
  Clock,
  MapPin,
  Users,
  Trophy,
  CheckCircle2,
  QrCode,
  ArrowRight,
  ArrowLeft,
  GitBranch,
  Github,
  Globe,
  FileText,
  Sparkles,
  Smartphone,
  CreditCard,
  ShieldCheck,
  Code2,
  Search,
  Filter,
  Copy,
  Check,
  Medal,
  ChevronRight,
  AlertCircle,
  Plus,
  Trash2,
  Layers,
  Printer,
  X,
  Ticket,
  UserCheck,
  LogOut,
  Lock,
  ListChecks,
  ExternalLink,
  Clock as ClockIcon,
} from "lucide-react";
import { PassTear } from "@/components/PassTear";
import { QrMatrix } from "@/components/QrMatrix";
import { buildTicketQrPayload } from "@/lib/qr";
import { hasPassed } from "@/lib/eventTime";
import { isValidEmail } from "@/lib/security";
import { formatPhaseDeadlineCountdown } from "@/lib/appInstallAndAlerts";
import { ParticipantAuthModal } from "./ParticipantAuthModal";
import { PortalAppAndAlertsBar } from "./PortalAppAndAlertsBar";
import { StudentCommunityHub } from "./StudentCommunityHub";

export const StudentPortal: React.FC = () => {
  const {
    events,
    teams: allTeams,
    studentTeamIds,
    submissions,
    eventAlerts,
    registerTeam,
    submitMilestone,
    currentParticipant,
    logoutParticipant,
    offlineWorkspaceOps,
  } = useStore();
  // Never the whole roster: an organizer's data may be on this device too.
  const teams = useMemo(
    () => getMyTeams({ teams: allTeams, studentTeamIds, currentParticipant }),
    [allTeams, studentTeamIds, currentParticipant]
  );

  // State: selectedEventId is null when student is browsing the Events Catalog
  // When an event is clicked, selectedEventId is set to that event's id
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);

  // Search & category filter on the selection catalog
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("all");

  // Tab inside selected event: "register" | "submit" | "community"
  const [activeTab, setActiveTab] = useState<"register" | "submit" | "community">("register");

  // Form registration state
  const [teamName, setTeamName] = useState("");
  const [leaderName, setLeaderName] = useState("");
  const [leaderEmail, setLeaderEmail] = useState("");
  const [collegeName, setCollegeName] = useState("");
  const [teammates, setTeammates] = useState<{ id: string; name: string; email: string }[]>([
    { id: "m2", name: "", email: "" },
  ]);
  const [utrNumber, setUtrNumber] = useState("");
  const [issuedTeamId, setIssuedTeamId] = useState<string | null>(null);
  // Read from the store, so the pass follows the server's number and payment status.
  const issuedTicket = teams.find((t) => t.id === issuedTeamId) || null;
  const [isRegistering, setIsRegistering] = useState(false);
  const [registerError, setRegisterError] = useState<string | null>(null);
  const [passModalData, setPassModalData] = useState<{
    team: RegisteredTeam;
    event?: Event;
  } | null>(null);
  const [copiedToken, setCopiedToken] = useState<string | null>(null);
  const [isSyncingEvents, setIsSyncingEvents] = useState(false);

  const handleRefreshEvents = useCallback(async (silent = false) => {
    if (!silent) setIsSyncingEvents(true);
    try {
      await Promise.all([fetchPortalEventsFromServer(), fetchStudentWorkspaceFromServer()]);
    } finally {
      if (!silent) setIsSyncingEvents(false);
    }
  }, []);

  useEffect(() => {
    if (typeof process !== "undefined" && Boolean(process.env?.VITEST)) {
      return;
    }
    void handleRefreshEvents(false);

    // Real-time background polling for organizer notifications ("Lunch ready", phase deadlines, etc.)
    const pollInterval = window.setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      void handleRefreshEvents(true);
    }, 12_000);

    const onVisibilityOrFocus = () => {
      if (typeof document !== "undefined" && document.hidden) return;
      void handleRefreshEvents(true);
    };

    window.addEventListener("focus", onVisibilityOrFocus);
    document.addEventListener("visibilitychange", onVisibilityOrFocus);

    return () => {
      window.clearInterval(pollInterval);
      window.removeEventListener("focus", onVisibilityOrFocus);
      document.removeEventListener("visibilitychange", onVisibilityOrFocus);
    };
  }, [handleRefreshEvents]);

  const [copiedUpi, setCopiedUpi] = useState(false);

  // Participant Auth & Dynamic Phase Submission State
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [authModalTab, setAuthModalTab] = useState<"signup" | "login">("signup");
  const [activePhaseId, setActivePhaseId] = useState<string>("");
  const [selectedSubmitTeamId, setSelectedSubmitTeamId] = useState<string>("");
  const [submitMessage, setSubmitMessage] = useState<string | null>(null);
  const [subGithub, setSubGithub] = useState("");
  const [subDemo, setSubDemo] = useState("");
  const [subDeck, setSubDeck] = useState("");
  const [subProblem, setSubProblem] = useState("");
  const [subNotes, setSubNotes] = useState("");
  const [isSubSubmitted, setIsSubSubmitted] = useState(false);

  // Auto-fill leader info & hydrate enrolled squads/submissions when Participant is logged in
  useEffect(() => {
    if (!currentParticipant) return;
    setLeaderName((prev) => prev || currentParticipant.name);
    setLeaderEmail((prev) => prev || currentParticipant.email);
    setCollegeName((prev) => prev || currentParticipant.college);

    void fetchStudentWorkspaceFromServer();
  }, [currentParticipant]);

  // URL Query Sync + Browser Back/Forward Support (?view=portal&event=...&pass=...)
  const syncFromUrl = useCallback(() => {
    if (typeof window === "undefined") return;
    const p = new URLSearchParams(window.location.search);
    const eventParam = p.get("event");
    const passParam = p.get("pass");
    const { events: storeEvents } = useStore.getState();
    const storeTeams = getMyTeams(useStore.getState());

    if (eventParam && storeEvents.some((e) => e.id === eventParam)) {
      setSelectedEventId((prev) => (prev === eventParam ? prev : eventParam));
      if (passParam) {
        const matched = storeTeams.find(
          (t) =>
            t.eventId === eventParam &&
            (t.id === passParam || t.ticketId.toUpperCase() === passParam.toUpperCase())
        );
        if (matched) setIssuedTeamId(matched.id);
      } else {
        setIssuedTeamId(null);
      }
    } else if (!eventParam) {
      setSelectedEventId((prev) => (prev === null ? prev : null));
      setIssuedTeamId(null);
    }
  }, []);

  useEffect(() => {
    syncFromUrl();
    window.addEventListener("popstate", syncFromUrl);
    return () => window.removeEventListener("popstate", syncFromUrl);
  }, [syncFromUrl]);

  // Also resolve deep-link ?event= once persisted/server events hydrate
  useEffect(() => {
    if (events.length > 0 && selectedEventId === null) {
      syncFromUrl();
    }
  }, [events, selectedEventId, syncFromUrl]);

  const currentEvent = selectedEventId
    ? events.find((e) => e.id === selectedEventId) || null
    : null;

  // Format date helper
  const formatDate = (iso: string) => {
    try {
      return new Date(iso).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      });
    } catch {
      return iso;
    }
  };

  const formatTime = (iso: string) => {
    try {
      return new Date(iso).toLocaleTimeString("en-US", {
        hour: "2-digit",
        minute: "2-digit",
      });
    } catch {
      return "";
    }
  };

  const handleSelectEvent = (eventId: string) => {
    setSelectedEventId(eventId);
    setIssuedTeamId(null);
    pushAppUrl({ view: "portal", eventId });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleBackToCatalog = () => {
    setSelectedEventId(null);
    setIssuedTeamId(null);
    pushAppUrl({ view: "portal" });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleCopyUpi = (upiId?: string) => {
    if (!upiId) return;
    navigator.clipboard.writeText(upiId);
    setCopiedUpi(true);
    setTimeout(() => setCopiedUpi(false), 2000);
  };

  const handleCopyToken = (token: string) => {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      navigator.clipboard.writeText(token);
      setCopiedToken(token);
      setTimeout(() => setCopiedToken(null), 2000);
    }
  };

  const handlePrintPass = () => {
    if (typeof window !== "undefined") {
      window.print();
    }
  };

  const handleAddTeammate = () => {
    if (!currentEvent) return;
    if (teammates.length < currentEvent.teamSizeMax - 1) {
      setTeammates([
        ...teammates,
        { id: `m-${Date.now()}`, name: "", email: "" },
      ]);
    }
  };

  const handleRemoveTeammate = (index: number) => {
    setTeammates(teammates.filter((_, i) => i !== index));
  };

  const handleUpdateTeammate = (index: number, field: "name" | "email", val: string) => {
    const updated = [...teammates];
    updated[index][field] = val;
    setTeammates(updated);
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentEvent || isRegistering || !teamName.trim() || !leaderEmail.trim()) return;
    const named = teammates.filter((tm) => tm.name.trim());
    if (named.some((tm) => tm.email.trim() && !isValidEmail(tm.email.trim()))) {
      setRegisterError("One of the teammate emails is not valid.");
      return;
    }
    setRegisterError(null);
    setIsRegistering(true);

    const members: TeamMember[] = [
      {
        id: "m1",
        name: leaderName.trim() || "Lead",
        email: leaderEmail.trim(),
        college: collegeName.trim(),
        role: "lead",
      },
    ];

    teammates.forEach((tm, idx) => {
      if (tm.name.trim()) {
        members.push({
          id: tm.id || `m${idx + 2}`,
          name: tm.name.trim(),
          email: tm.email.trim(),
          college: collegeName.trim(),
          role: "member",
        });
      }
    });

    const created = registerTeam({
      eventId: currentEvent.id,
      participantId: currentParticipant?.id,
      registrationSource: "portal",
      teamName: teamName.trim(),
      leaderName: leaderName.trim() || "Team Lead",
      leaderEmail: leaderEmail.trim(),
      collegeName: collegeName.trim(),
      members,
      paymentStatus: currentEvent.isPaid ? "pending" : "free",
      utrNumber: currentEvent.isPaid ? utrNumber.trim() : undefined,
    });

    const outcome = await waitForRegistration(created.id);
    setIsRegistering(false);
    if (outcome.status === "refused") {
      setRegisterError(outcome.error || "The registration was not accepted. Please try again.");
      return;
    }
    setIssuedTeamId(created.id);
    pushAppUrl({
      view: "portal",
      eventId: currentEvent.id,
      // The squad id, not the pass number: that is a secret, and addresses get shared.
      passTicketId: created.id,
    });
  };

  const eventPhases = getEventPhases(currentEvent);
  const selectedPhaseObj =
    eventPhases.find((p) => p.id === activePhaseId) || eventPhases[0] || null;

  const myEnrolledEventTeams = currentEvent
    ? teams.filter((t) => t.eventId === currentEvent.id)
    : [];
  const submitTeam =
    myEnrolledEventTeams.find((t) => t.id === selectedSubmitTeamId) || myEnrolledEventTeams[0];
  const isWaiting = (action: string) => offlineWorkspaceOps.some((c) => c.action === action);
  const isSubmissionWaiting = isWaiting("submitMilestone");
  const isPhaseClosed = Boolean(
    selectedPhaseObj && hasPassed(selectedPhaseObj.deadline, currentEvent?.timezoneOffsetMinutes)
  );
  const isRegistrationClosed = Boolean(
    currentEvent &&
      hasPassed(currentEvent.registrationDeadline, currentEvent.timezoneOffsetMinutes)
  );

  const handleSubmitMilestone = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentEvent) return;

    if (!submitTeam || isPhaseClosed) return;

    if (!subGithub.trim() && !subDemo.trim() && !subDeck.trim()) return;

    setSubmitMessage(null);
    const outcome = await submitMilestone({
      teamId: submitTeam.id,
      teamName: submitTeam.teamName,
      participantId: currentParticipant?.id,
      eventId: currentEvent.id,
      phase: selectedPhaseObj ? selectedPhaseObj.order : 1,
      phaseId: selectedPhaseObj?.id,
      phaseTitle: selectedPhaseObj?.title,
      problemStatement:
        subProblem.trim() || selectedPhaseObj?.title || "Phase Deliverable",
      submissionNotes: subNotes.trim() || undefined,
      techStack: ["Web", "Submission"],
      githubRepoUrl: subGithub.trim() || subDemo.trim() || subDeck.trim(),
      liveDemoUrl: subDemo.trim() || undefined,
      presentationDeckUrl: subDeck.trim() || undefined,
      commitsCount: 1,
    });
    if (outcome.status === "queued") return;
    if (outcome.status === "refused") {
      setSubmitMessage(outcome.error || "The links were not accepted. Please try again.");
      return;
    }

    setIsSubSubmitted(true);
    setTimeout(() => setIsSubSubmitted(false), 5000);
  };

  /* Apple Wallet Pass Content */
  const renderWalletPassContent = (
    isPreview: boolean,
    overrideData?: {
      event?: Event;
      id: string;
      ticketId: string;
      teamName: string;
      leaderName: string;
      collegeName: string;
      paymentStatus?: RegisteredTeam["paymentStatus"];
    }
  ) => {
    const passEvent = overrideData?.event || currentEvent;
    const passTeamId = overrideData?.id || issuedTicket?.id || "pending-registration";
    const passTicketId = overrideData?.ticketId || issuedTicket?.ticketId || "PENDING-REGISTRATION";
    const passTeamName =
      overrideData?.teamName || issuedTicket?.teamName || teamName.trim() || "Your Squad Name";
    const passLeaderName =
      overrideData?.leaderName || issuedTicket?.leaderName || leaderName.trim() || "Team Leader Name";
    const passCollegeName =
      overrideData?.collegeName ||
      issuedTicket?.collegeName ||
      collegeName.trim() ||
      "Participant Institution";
    const isVerified = Boolean(overrideData || issuedTicket);
    const isPaymentPending =
      (overrideData || issuedTicket)?.paymentStatus === "pending";

    const statusText = isPaymentPending ? "Payment pending" : isVerified ? "Ready to scan" : "Preview";

    return (
      <div className="space-y-4">
        <div className="overflow-hidden rounded-2xl border border-slate-300 bg-white text-slate-900">
          <div className="flex items-center justify-between gap-3 bg-amber-400 px-5 py-3.5">
            <span className="text-base font-bold [font-stretch:115%]">Festra admit pass</span>
            <span
              className={`rounded-md px-2.5 py-1 text-xs font-semibold ${
                isPaymentPending || !isVerified ? "bg-white text-slate-900" : "bg-emerald-600 text-white"
              }`}
            >
              {statusText}
            </span>
          </div>
          <div className="space-y-4 px-6 py-5">
            <div>
              <div className="text-2xl font-bold leading-tight [font-stretch:112%] [overflow-wrap:anywhere]">{passTeamName}</div>
              <div className="mt-1 text-base text-slate-700">{passEvent?.title}</div>
            </div>
            <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
              <div className="min-w-0">
                <dt className="text-slate-600">Team lead</dt>
                <dd className="font-semibold [overflow-wrap:anywhere]">{passLeaderName}</dd>
              </div>
              <div className="min-w-0">
                <dt className="text-slate-600">College</dt>
                <dd className="font-semibold [overflow-wrap:anywhere]">{passCollegeName}</dd>
              </div>
              <div className="min-w-0 sm:col-span-2">
                <dt className="text-slate-600">Venue</dt>
                <dd className="font-semibold [overflow-wrap:anywhere]">{passEvent?.venue}</dd>
              </div>
            </dl>
          </div>
          <PassTear page="border border-slate-300 bg-slate-50" />
          <div className="flex flex-col items-center gap-3 px-6 py-6 text-center">
            <QrMatrix
              value={buildTicketQrPayload(passEvent?.id || "default-event", passTeamId, passTicketId)}
              size={isPreview ? 132 : 200}
              fgColor="#132126"
              ariaLabel="Student Admit Pass QR Code"
              className={isPreview ? "opacity-25" : ""}
            />
            <div className="text-lg font-bold tabular-nums break-all">
              {isVerified ? passTicketId : "Your pass number appears here"}
            </div>
            <p className="text-sm text-slate-600">
              {isVerified
                ? "Show this at the gate. One scan checks in the whole squad."
                : "The pass can be scanned once you register."}
            </p>
          </div>
        </div>

        {!isPreview && isVerified && (
          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => handleCopyToken(passTicketId)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-100 transition"
            >
              {copiedToken === passTicketId ? (
                <>
                  <Check className="h-4 w-4 text-emerald-600" />
                  <span className="text-emerald-700">Token Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4 text-blue-600" />
                  <span>Copy Admit Token</span>
                </>
              )}
            </button>

            <div className="flex flex-wrap items-center gap-2">
              {!overrideData && passEvent && (
                <button
                  type="button"
                  onClick={() => {
                    const matched =
                      teams.find((t) => t.id === passTeamId) ||
                      ({
                        id: passTeamId,
                        ticketId: passTicketId,
                        teamName: passTeamName,
                        leaderName: passLeaderName,
                        leaderEmail: leaderEmail.trim(),
                        collegeName: passCollegeName,
                        eventId: passEvent.id,
                        members: [],
                        paymentStatus: passEvent.isPaid ? "pending" : "free",
                        checkedIn: false,
                        registeredAt: new Date().toISOString(),
                      } as RegisteredTeam);
                    setPassModalData({ team: matched, event: passEvent });
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-4 py-2.5 text-sm font-bold text-blue-700 hover:bg-blue-100 transition"
                >
                  <QrCode className="h-4 w-4" />
                  <span>Fullscreen Pass</span>
                </button>
              )}

              <button
                type="button"
                onClick={handlePrintPass}
                className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-blue-700 transition shadow-sm"
              >
                <Printer className="h-4 w-4" />
                <span>Print / Save Pass</span>
              </button>
            </div>
          </div>
        )}
      </div>
    );
  };

  const renderPassModal = () => {
    if (!passModalData) return null;
    const modalEvent =
      passModalData.event || events.find((e) => e.id === passModalData.team.eventId);

    return (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
        onClick={() => setPassModalData(null)}
      >
        <div
          className="relative w-full max-w-lg max-h-[90dvh] overflow-y-auto animate-in fade-in zoom-in-95 duration-150 pt-3 pr-1"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => setPassModalData(null)}
            aria-label="Close Admit Pass"
            className="absolute top-1 right-0 z-10 flex h-9 w-9 items-center justify-center rounded-full bg-white text-slate-700 border border-slate-200 shadow-lg hover:bg-slate-50 transition"
          >
            <X className="h-4 w-4" />
          </button>

          {renderWalletPassContent(false, {
            event: modalEvent,
            id: passModalData.team.id,
            ticketId: passModalData.team.ticketId,
            teamName: passModalData.team.teamName,
            leaderName: passModalData.team.leaderName,
            collegeName: passModalData.team.collegeName,
          })}
        </div>
      </div>
    );
  };

  const renderSubmissionSummary = () => (
    <div className="rounded-2xl border border-slate-300 bg-white p-6">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-lg font-bold">{selectedPhaseObj?.title || "Your submission"}</h3>
          <p className="text-sm text-slate-600">{submitTeam?.teamName || teamName.trim() || "Choose a squad"}</p>
        </div>
        <span
          className={`shrink-0 rounded-md px-2.5 py-1 text-xs font-semibold ${
            isSubSubmitted ? "bg-emerald-600 text-white" : "bg-amber-200 text-slate-900"
          }`}
        >
          {isSubSubmitted ? "Submitted" : "Not sent yet"}
        </span>
      </div>
      <dl className="mt-4 divide-y divide-slate-200 border-t border-slate-200 text-sm">
        {(
          [
            ["Repository", subGithub],
            ["Live demo", subDemo],
            ["Slides or document", subDeck],
          ] as const
        ).map(([label, value]) => (
          <div key={label} className="py-3">
            <dt className="text-slate-600">{label}</dt>
            <dd className="font-semibold [overflow-wrap:anywhere]">{value.trim() || "Not added"}</dd>
          </div>
        ))}
      </dl>
    </div>
  );

  // Filter events for the Catalog View
  const categories = ["all", ...Array.from(new Set(events.map((e) => e.category)))];

  const filteredEvents = events.filter((ev) => {
    const matchesCategory = selectedCategory === "all" || ev.category === selectedCategory;
    const q = searchQuery.trim().toLowerCase();
    const matchesQuery =
      !q ||
      ev.title.toLowerCase().includes(q) ||
      ev.tagline.toLowerCase().includes(q) ||
      ev.venue.toLowerCase().includes(q) ||
      ev.category.toLowerCase().includes(q);
    return matchesCategory && matchesQuery;
  });

  // Calculate fest-wide summary numbers
  const totalPrizePools = events.map((e) => e.prizes.pool);

  const renderParticipantAccountBar = () => (
    <div className="rounded-2xl border border-blue-200 bg-white px-4 py-3 shadow-xs flex flex-wrap items-center justify-between gap-3">
      {currentParticipant ? (
        <>
          <div className="flex items-center gap-2.5 text-xs sm:text-sm min-w-0">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 shrink-0">
              <UserCheck className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="font-bold text-slate-900 truncate">
                {currentParticipant.name}{" "}
                <span className="font-normal text-slate-500">
                  ({currentParticipant.email})
                </span>
              </div>
              <div className="text-xs text-slate-500 truncate">
                {currentParticipant.college}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={logoutParticipant}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 transition"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Log Out</span>
          </button>
        </>
      ) : (
        <>
          <div className="text-xs sm:text-sm text-slate-600">
            <strong className="text-blue-950">Participant Account:</strong>{" "}
            Sign up or log in to manage your passes and submit links across every event phase.
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setAuthModalTab("login");
                setIsAuthModalOpen(true);
              }}
              className="rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs font-bold text-blue-700 hover:bg-blue-100 transition"
            >
              Log In
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthModalTab("signup");
                setIsAuthModalOpen(true);
              }}
              className="rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-blue-700 transition shadow-xs"
            >
              Create Participant Account
            </button>
          </div>
        </>
      )}
    </div>
  );

  // =========================================================================
  // STEP 1: CHOOSE WHICH EVENT TO PARTICIPATE (EVENTS CATALOG / SELECTION PAGE)
  // =========================================================================
  if (!currentEvent) {
    return (
      <div className="max-w-6xl mx-auto py-6 sm:py-8 space-y-6 sm:space-y-8">
        {renderPassModal()}
        <ParticipantAuthModal
          isOpen={isAuthModalOpen}
          onClose={() => setIsAuthModalOpen(false)}
          defaultTab={authModalTab}
        />
        {renderParticipantAccountBar()}

        {/* Selection Hero Banner */}
        <div className="rounded-3xl border border-blue-100 bg-white p-6 sm:p-10 space-y-4 shadow-sm relative overflow-hidden">
          <div>
            <h1 className="type-display text-4xl sm:text-5xl">Choose your event</h1>
            <p className="mt-3 max-w-[56ch] text-base text-slate-700">
              Read the rules, schedule and prizes, then register your squad. You get a QR pass straight away.
            </p>
            <p className="mt-2 text-base font-semibold" role="status">
              {isSyncingEvents && events.length === 0
                ? "Loading events"
                : `${events.length} ${events.length === 1 ? "event" : "events"} listed`}
            </p>
          </div>

          {/* Quick Search & Category Filters */}
          <div className="border-t border-slate-100 pt-5 space-y-3">
            <div className="flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
                <input
                  type="text"
                  placeholder="Search events by title, keyword, or venue..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-10 pr-4 py-2.5 text-sm text-slate-900 placeholder-slate-500 focus:border-blue-600 focus:bg-white focus:outline-none transition shadow-sm"
                />
              </div>

              {/* Category Pills */}
              <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
                {categories.map((cat) => (
                  <button
                    key={cat}
                    onClick={() => setSelectedCategory(cat)}
                    className={`rounded-xl px-4 py-2 text-sm font-semibold capitalize whitespace-nowrap transition min-h-[40px] ${
                      selectedCategory === cat
                        ? "bg-blue-600 text-white shadow-sm"
                        : "border border-slate-200 bg-white text-slate-600 hover:text-blue-900 hover:bg-blue-50"
                    }`}
                  >
                    {cat === "all" ? "All" : cat.replace("_", " ")}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        <PortalAppAndAlertsBar
          alerts={eventAlerts}
          events={events}
          enrolledEventIds={teams.map((t) => t.eventId)}
          activeEventId={null}
        />

        {/* MY REGISTERED ADMIT PASSES (QUICK ACCESS) */}
        {teams.length > 0 && (
          <div className="rounded-3xl border border-emerald-200 bg-emerald-50/60 p-5 sm:p-6 space-y-4 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-sm">
                  <Ticket className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="font-extrabold tracking-tight text-xl sm:text-2xl text-emerald-950">
                    My Registered Admit Passes ({teams.length})
                  </h2>
                  <p className="text-xs sm:text-sm text-emerald-800">
                    Quick access to your generated QR passes for entrance check-in.
                  </p>
                </div>
              </div>
            </div>

            <div className="grid gap-3 grid-cols-1 md:grid-cols-2 lg:grid-cols-3">
              {teams.map((tm) => {
                const ev = events.find((e) => e.id === tm.eventId);
                return (
                  <div
                    key={tm.id}
                    className="rounded-2xl border border-emerald-200 bg-white p-4 flex items-center justify-between gap-3 shadow-xs"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-xs font-bold text-blue-600 truncate">
                        {ev?.title || "Campus Event"}
                      </div>
                      <div className="text-sm font-bold text-slate-950 truncate">
                        {tm.teamName}
                      </div>
                      <div className="text-xs font-bold text-emerald-700 tabular-nums">
                        {tm.ticketId}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPassModalData({ team: tm, event: ev })}
                      className="shrink-0 inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2.5 text-xs sm:text-sm font-bold text-white hover:bg-blue-700 transition shadow-sm"
                    >
                      <QrCode className="h-4 w-4" />
                      <span>View Pass</span>
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Events Cards Grid */}
        <div className="grid gap-5 grid-cols-1 md:grid-cols-2 lg:grid-cols-2">
          {filteredEvents.map((ev) => {
            const eventPasses = teams.filter((t) => t.eventId === ev.id);
            const latestPass = eventPasses[eventPasses.length - 1];
            return (
              <div
                key={ev.id}
                onClick={() => handleSelectEvent(ev.id)}
                className="group relative overflow-hidden rounded-3xl border border-blue-100 bg-white p-6 transition cursor-pointer flex flex-col justify-between hover:border-blue-500 hover:shadow-xl hover:"
              >
<div className="space-y-4 pt-1">
                  {/* Badges: Category & Ticket Price */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="rounded-md px-3 py-1 text-xs font-bold bg-blue-50 text-blue-700 border border-blue-200 capitalize">
                      {ev.category.replace("_", " ")}
                    </span>
                    <div className="flex items-center gap-2">
                      {latestPass && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setPassModalData({ team: latestPass, event: ev });
                          }}
                          className="inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-bold bg-emerald-600 text-white hover:bg-emerald-700 transition shadow-xs"
                        >
                          <QrCode className="h-3.5 w-3.5" />
                          <span>Pass: {latestPass.ticketId}</span>
                        </button>
                      )}
                      <span className="rounded-md px-3 py-1 text-xs font-semibold tabular-nums bg-emerald-50 text-emerald-700 border border-emerald-200">
                        {ev.isPaid ? `₹${ev.ticketPrice} / Squad` : "Free Entry"}
                      </span>
                    </div>
                  </div>

                  {/* Title & Tagline */}
                  <div>
                    <h3 className="font-extrabold tracking-tight text-2xl sm:text-3xl text-blue-950 group-hover:text-blue-600 transition leading-snug">
                      {ev.title}
                    </h3>
                    <p className="mt-1.5 line-clamp-2 text-sm text-slate-600 leading-relaxed">
                      {ev.tagline}
                    </p>
                  </div>

                  {/* Logistics Info Row */}
                  <div className="grid grid-cols-2 gap-2 text-xs sm:text-sm text-slate-600 border-t border-slate-100 pt-3">
                    <div className="flex items-center gap-1.5 truncate">
                      <MapPin className="h-4 w-4 text-blue-500 flex-shrink-0" />
                      <span className="truncate">{ev.venue}</span>
                    </div>
                    <div className="flex items-center gap-1.5 truncate">
                      <Calendar className="h-4 w-4 text-blue-500 flex-shrink-0" />
                      <span>{formatDate(ev.startDate)}</span>
                    </div>
                    <div className="flex items-center gap-1.5 truncate">
                      <Users className="h-4 w-4 text-blue-500 flex-shrink-0" />
                      <span>{ev.teamSizeMin}–{ev.teamSizeMax} Members</span>
                    </div>
                    <div className="flex items-center gap-1.5 truncate">
                      <Trophy className="h-4 w-4 text-amber-500 flex-shrink-0" />
                      <span>Pool: <strong className="text-blue-950">{ev.prizes.pool}</strong></span>
                    </div>
                  </div>
                </div>

                {/* Card Action Footer */}
                <div className="mt-5 pt-4 border-t border-slate-100 flex items-center justify-between gap-2">
                  <span className="text-xs sm:text-sm font-medium text-slate-500">
                    {ev.maxTeams - ev.currentTeamsCount} slots open
                  </span>

                  <div className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-bold text-white group-hover:bg-blue-700 transition shadow-sm">
                    <span>View and register</span>
                    <ChevronRight className="h-4 w-4 transition" />
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {filteredEvents.length === 0 && (
          <div className="rounded-3xl border border-blue-100 bg-white p-12 text-center space-y-3">
            <AlertCircle className="h-8 w-8 text-slate-500 mx-auto" />
            <h3 className="font-extrabold tracking-tight text-2xl text-blue-950">
              {events.length === 0
                ? isSyncingEvents
                  ? "Loading Published Events..."
                  : "No Published Events Yet"
                : "No Matching Events Found"}
            </h3>
            <p className="text-sm text-slate-500">
              {events.length === 0
                ? "Waiting for organizer event sync. Tap refresh if an event was just published."
                : "Try adjusting your search query or category filter."}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              {events.length > 0 && (
                <button
                  onClick={() => {
                    setSearchQuery("");
                    setSelectedCategory("all");
                  }}
                  className="inline-flex items-center gap-1 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white"
                >
                  Reset Filters
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleRefreshEvents(false)}
                disabled={isSyncingEvents}
                className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-5 py-2.5 text-sm font-semibold text-blue-700 hover:bg-blue-100 transition disabled:opacity-60"
              >
                {isSyncingEvents ? "Refreshing..." : "Refresh Events"}
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  const currentEventTeams = teams.filter((t) => t.eventId === currentEvent.id);
  const latestEventTeam = currentEventTeams[currentEventTeams.length - 1];

  // =========================================================================
  // STEP 2 & 3: EVENT DETAILS VIEW + REGISTRATION FORM
  // =========================================================================
  return (
    <div className="max-w-6xl mx-auto py-6 sm:py-8 space-y-6 sm:space-y-8">
      {renderPassModal()}
      <ParticipantAuthModal
        isOpen={isAuthModalOpen}
        onClose={() => setIsAuthModalOpen(false)}
        defaultTab={authModalTab}
      />
      {renderParticipantAccountBar()}
      <PortalAppAndAlertsBar
        alerts={eventAlerts}
        events={events}
        enrolledEventIds={teams.map((t) => t.eventId)}
        activeEventId={currentEvent.id}
      />

      {/* Top Navigation: Back to Selection Catalog */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-blue-100 pb-4">
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={handleBackToCatalog}
            className="inline-flex items-center gap-2 rounded-xl border border-blue-200 bg-white px-4 py-2.5 text-sm font-bold text-blue-700 hover:bg-blue-50 transition shadow-sm"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Browse Events</span>
          </button>
          <span className="text-sm text-slate-500">/</span>
          <span className="text-xs sm:text-sm font-bold text-slate-500 capitalize">
            {currentEvent.category.replace("_", " ")}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {latestEventTeam && (
            <button
              type="button"
              onClick={() => setPassModalData({ team: latestEventTeam, event: currentEvent })}
              className="inline-flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-5 py-2.5 text-sm font-bold text-emerald-700 hover:bg-emerald-100 transition shadow-sm"
            >
              <QrCode className="h-4 w-4" />
              <span>View Admit Pass ({latestEventTeam.ticketId})</span>
            </button>
          )}
          <a
            href="#registration-section"
            onClick={() => setActiveTab("register")}
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-blue-700 transition shadow-sm"
          >
            <span>Register squad</span>
          </a>
        </div>
      </div>

      {/* EVENT DETAILS SECTION */}
      <div className="space-y-6">
        {/* Main Hero Header */}
        <div className="rounded-3xl border border-blue-100 bg-white p-6 sm:p-8 space-y-5 shadow-sm relative overflow-hidden">

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 relative z-10 pt-1">
            <div className="space-y-2">
              <span className="inline-block rounded-md px-3 py-1 text-xs font-bold bg-blue-50 text-blue-700 border border-blue-200 capitalize">
                {currentEvent.category.replace("_", " ")}
              </span>
              <h1 className="font-extrabold tracking-tight text-3xl sm:text-4xl text-blue-950">
                {currentEvent.title}
              </h1>
              <p className="text-sm text-slate-600 max-w-xl leading-relaxed">
                {currentEvent.tagline}
              </p>
            </div>

            <div className="rounded-2xl border border-blue-100 bg-blue-50/60 p-4 text-center sm:min-w-[200px] flex-shrink-0">
              <div className="text-xs font-bold text-slate-500">Total Prize Pool</div>
              <div className="text-2xl sm:text-3xl font-extrabold text-blue-600 mt-0.5">{currentEvent.prizes.pool}</div>
              <div className="text-xs sm:text-sm text-emerald-700 font-bold mt-1">
                {currentEvent.isPaid ? `₹${currentEvent.ticketPrice} / Squad` : "Free Entry"}
              </div>
            </div>
          </div>

          {/* Logistics Quick Pill Row */}
          <div className="flex flex-wrap items-center gap-4 text-xs sm:text-sm text-slate-600 border-t border-slate-100 pt-4">
            <div className="flex items-center gap-1.5">
              <MapPin className="h-4 w-4 text-blue-500" />
              <span className="text-slate-800 font-medium">{currentEvent.venue}</span>
            </div>
            <div className="flex items-center gap-1.5">
              <Users className="h-4 w-4 text-blue-500" />
              <span>{currentEvent.teamSizeMin}–{currentEvent.teamSizeMax} Members / Squad</span>
            </div>
            <div className="flex items-center gap-1.5">
              <Clock className="h-4 w-4 text-blue-500" />
              <span className="text-emerald-700 font-semibold">Registration Open</span>
            </div>
          </div>
        </div>

        {/* 2-Column Details Grid: Description & Schedule + Prizes & Rules */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Column: Full Description & Schedule Timeline */}
          <div className="lg:col-span-7 space-y-6">
            {/* About / Description Card */}
            <div className="rounded-3xl border border-blue-100 bg-white p-6 space-y-3 shadow-sm">
              <h3 className="font-extrabold tracking-tight text-lg sm:text-xl text-blue-950">About this event</h3>
              <p className="text-xs sm:text-sm text-slate-700 leading-relaxed whitespace-pre-line">
                {currentEvent.description}
              </p>
            </div>

            {/* Schedule & Timing Card */}
            <div className="rounded-3xl border border-blue-100 bg-white p-6 space-y-4 shadow-sm">
              <h3 className="font-extrabold tracking-tight text-lg sm:text-xl text-blue-950">Schedule</h3>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs sm:text-sm">
                <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-1">
                  <div className="text-xs font-bold text-slate-500">Event Starts</div>
                  <div className="font-bold text-slate-900">{formatDate(currentEvent.startDate)}</div>
                  <div className="text-xs text-slate-500">{formatTime(currentEvent.startDate)}</div>
                </div>

                <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-1">
                  <div className="text-xs font-bold text-slate-500">Event Concludes</div>
                  <div className="font-bold text-slate-900">{formatDate(currentEvent.endDate)}</div>
                  <div className="text-xs text-slate-500">{formatTime(currentEvent.endDate)}</div>
                </div>

                <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 space-y-1">
                  <div className="text-xs font-bold text-rose-600">Registration Deadline</div>
                  <div className="font-bold text-rose-950">{formatDate(currentEvent.registrationDeadline)}</div>
                  <div className="text-xs text-rose-700">{formatTime(currentEvent.registrationDeadline)}</div>
                </div>
              </div>
            </div>

            {/* Participation Rules & Guidelines Card */}
            <div className="rounded-3xl border border-blue-100 bg-white p-6 space-y-4 shadow-sm">
              <h3 className="font-extrabold tracking-tight text-lg sm:text-xl text-blue-950">Rules</h3>

              <div className="space-y-2.5">
                {currentEvent.rules && currentEvent.rules.length > 0 ? (
                  currentEvent.rules.map((rule, idx) => (
                    <div
                      key={idx}
                      className="flex items-start gap-2.5 rounded-xl border border-slate-100 bg-slate-50/70 p-3 text-xs sm:text-sm text-slate-700"
                    >
                      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-blue-600 text-white text-xs font-bold flex-shrink-0 mt-0.5">
                        {idx + 1}
                      </span>
                      <span className="leading-relaxed">{rule}</span>
                    </div>
                  ))
                ) : (
                  <p className="text-xs sm:text-sm text-slate-500">Standard campus hackathon regulations apply.</p>
                )}
              </div>
            </div>
          </div>

          {/* Right Column: Prizes Breakdown & Payment Information */}
          <div className="lg:col-span-5 space-y-6">
            {/* Prizes Breakdown Card */}
            <div className="rounded-3xl border border-blue-100 bg-white p-6 space-y-4 shadow-sm">
              <h3 className="font-extrabold tracking-tight text-lg sm:text-xl text-blue-950">Prizes</h3>

              <div className="space-y-3 text-xs sm:text-sm">
                {/* 1st Prize */}
                <div className="flex items-center justify-between p-3.5 rounded-2xl bg-amber-50/80 border border-amber-200">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-400 text-slate-900 font-bold text-sm shadow-sm">
                      1st
                    </div>
                    <div>
                      <div className="font-bold text-amber-950 text-sm">
                        Champions
                      </div>
                      <div className="text-xs text-amber-800">Trophy + Winner Certificate</div>
                    </div>
                  </div>
                  <div className="font-extrabold text-lg text-amber-700">
                    {currentEvent.prizes.first}
                  </div>
                </div>

                {/* 2nd Prize */}
                <div className="flex items-center justify-between p-3.5 rounded-2xl bg-slate-100 border border-slate-300">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-400 text-white font-bold text-sm shadow-sm">
                      2nd
                    </div>
                    <div>
                      <div className="font-bold text-slate-900 text-sm">
                        Runners-Up
                      </div>
                      <div className="text-xs text-slate-600">Medal + Merit Certificate</div>
                    </div>
                  </div>
                  <div className="font-extrabold text-lg text-slate-800">
                    {currentEvent.prizes.second}
                  </div>
                </div>

                {/* 3rd Prize */}
                <div className="flex items-center justify-between p-3.5 rounded-2xl bg-orange-50 border border-orange-200">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-orange-400 text-white font-bold text-sm shadow-sm">
                      3rd
                    </div>
                    <div>
                      <div className="font-bold text-orange-950 text-sm">
                        Third Place
                      </div>
                      <div className="text-xs text-orange-800">Merit Certificate</div>
                    </div>
                  </div>
                  <div className="font-extrabold text-lg text-orange-700">
                    {currentEvent.prizes.third}
                  </div>
                </div>

                {/* Participation Certificates for all */}
                <div className="p-3.5 rounded-2xl bg-blue-50 border border-blue-200 text-xs text-blue-900 flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-blue-600 flex-shrink-0" />
                  <span>
                    Official verified digital certificates provided to all participants upon completion.
                  </span>
                </div>
              </div>
            </div>

            {/* Payment & Fee Card (if Paid Event) */}
            {currentEvent.isPaid && (
              <div className="rounded-3xl border border-blue-100 bg-white p-6 space-y-4 shadow-sm">
                <h3 className="font-extrabold tracking-tight text-lg sm:text-xl text-blue-950">Entry fee and UPI payment</h3>

                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-3 text-xs sm:text-sm">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-600">Entry Fee:</span>
                    <span className="font-extrabold text-lg text-blue-950">
                      ₹{currentEvent.ticketPrice} / Squad
                    </span>
                  </div>

                  <div className="border-t border-slate-200 pt-3 space-y-1">
                    <div className="text-xs font-bold text-slate-500">Pay via Official UPI ID:</div>
                    <div className="flex items-center justify-between gap-2 bg-white rounded-xl border border-slate-200 px-3 py-2 text-xs sm:text-sm tabular-nums">
                      <span className="text-blue-600 font-bold">{currentEvent.upiId || "Contact organizer for UPI"}</span>
                      <button
                        disabled={!currentEvent.upiId}
                        onClick={() => handleCopyUpi(currentEvent.upiId || "")}
                        className="text-xs font-bold text-slate-600 hover:text-blue-600 transition flex items-center gap-1"
                      >
                        {copiedUpi ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-emerald-600" />
                            <span className="text-emerald-600">Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  <p className="text-xs text-slate-500 leading-relaxed">
                    Pay using Google Pay, PhonePe, or Paytm. Copy your 12-digit Bank UTR/Transaction number to enter in the registration form below.
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* REGISTRATION FORM SECTION */}
      <div id="registration-section" className="space-y-4 pt-4 border-t border-blue-100">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-extrabold tracking-tight text-2xl sm:text-3xl text-blue-950">
              Register your squad
            </h2>
            <p className="text-sm text-slate-600">
              Registering for <strong className="text-blue-900">{currentEvent.title}</strong>. Fill in details to receive your digital admit ticket.
            </p>
          </div>

          {/* Portal Tabs: Register vs Milestone Submit vs Mentors & Team Finder */}
          <div className="flex flex-wrap items-center rounded-xl border border-slate-200 bg-white p-1.5 text-sm self-start sm:self-auto shadow-xs gap-1">
            <button
              onClick={() => setActiveTab("register")}
              className={`px-4 py-2 text-xs sm:text-sm font-bold rounded-lg transition ${
                activeTab === "register"
                  ? "bg-blue-600 text-white shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              1. Register Squad
            </button>
            <button
              onClick={() => setActiveTab("submit")}
              className={`px-4 py-2 text-xs sm:text-sm font-bold rounded-lg transition ${
                activeTab === "submit"
                  ? "bg-blue-600 text-white shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              2. Submissions ({eventPhases.length})
            </button>
            <button
              onClick={() => setActiveTab("community")}
              className={`px-4 py-2 text-xs sm:text-sm font-bold rounded-lg transition ${
                activeTab === "community"
                  ? "bg-slate-900 text-white shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              3. Mentors &amp; Team Finder
            </button>
          </div>
        </div>

        {/* Form and preview */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left Column: Interactive Form */}
          <div className="space-y-6 lg:col-span-7">
            {activeTab === "register" && (
              <>
                {issuedTicket ? (
                  /* Confirmed Card + Directly Accessible Admit Pass on ALL screens */
                  <div className="space-y-5">
                    <div className="rounded-3xl border border-emerald-200 bg-emerald-50 p-6 sm:p-7 text-center space-y-3 shadow-xs">
                      <CheckCircle2 className="h-9 w-9 text-emerald-600 mx-auto" />
                      <div>
                        <h3 className="font-extrabold tracking-tight text-2xl sm:text-3xl text-emerald-950">
                          Your squad is registered
                        </h3>
                        <p className="text-sm text-slate-700 mt-1">
                          Team <span className="font-bold text-slate-900">{issuedTicket.teamName}</span> is registered for {currentEvent.title}. Your Admit Pass is ready below.
                        </p>
                        {issuedTicket.paymentStatus === "pending" && (
                          <p className="text-sm font-medium text-amber-800 mt-1">
                            The organizer still has to confirm your payment. The pass works at the gate after that.
                          </p>
                        )}
                        {isWaiting("registerTeam") && (
                          <p className="text-sm font-medium text-amber-800 mt-1">
                            Saved on this device. It is sent to the organizer when you are back online.
                          </p>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                        <button
                          onClick={() => {
                            setIssuedTeamId(null);
                            pushAppUrl({ view: "portal", eventId: currentEvent.id });
                          }}
                          className="rounded-xl border border-slate-200 bg-white px-5 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50 transition shadow-sm"
                        >
                          Register Another Squad
                        </button>
                        <button
                          onClick={handleBackToCatalog}
                          className="rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-blue-700 transition shadow-sm"
                        >
                          Browse Events
                        </button>
                      </div>
                    </div>

                    {/* Directly Visible Full Admit Pass Card */}
                    <div>{renderWalletPassContent(false)}</div>
                  </div>
                ) : (
                  /* Registration Input Form */
                  <form
                    onSubmit={handleRegister}
                    className="rounded-3xl border border-blue-100 bg-white p-5 sm:p-7 space-y-4 text-sm shadow-sm"
                  >
                    <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                      <h3 className="font-extrabold tracking-tight text-lg sm:text-xl text-blue-950">
                        Squad Information
                      </h3>
                      
                    </div>

                    <div>
                      <label className="text-slate-700 font-medium">Squad / Team Name</label>
                      <input
                        type="text"
                        required
                        placeholder="e.g. Alpha Squad"
                        value={teamName}
                        onChange={(e) => setTeamName(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-slate-900 placeholder-slate-500 focus:border-blue-600 focus:bg-white focus:outline-none"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="text-slate-700 font-medium">Team Leader Name</label>
                        <input
                          type="text"
                          required
                          placeholder="Full Name"
                          value={leaderName}
                          onChange={(e) => setLeaderName(e.target.value)}
                          className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-slate-900 placeholder-slate-500 focus:border-blue-600 focus:bg-white focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="text-slate-700 font-medium">Leader College Email</label>
                        <input
                          type="email"
                          required
                          placeholder="lead@college.edu"
                          value={leaderEmail}
                          onChange={(e) => setLeaderEmail(e.target.value)}
                          className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-slate-900 placeholder-slate-500 focus:border-blue-600 focus:bg-white focus:outline-none"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="text-slate-700 font-medium">Institution / University</label>
                      <input
                        type="text"
                        required
                        value={collegeName}
                        onChange={(e) => setCollegeName(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
                      />
                    </div>

                    {/* Teammates Section */}
                    {currentEvent.teamSizeMax > 1 && (
                      <div className="space-y-2 border-t border-slate-100 pt-3">
                        <div className="flex items-center justify-between">
                          <label className="text-slate-700 font-medium">
                            Teammates ({teammates.filter((t) => t.name.trim()).length + 1} / {currentEvent.teamSizeMax} Members)
                          </label>
                          {teammates.length < currentEvent.teamSizeMax - 1 && (
                            <button
                              type="button"
                              onClick={handleAddTeammate}
                              className="text-xs font-bold text-blue-600 hover:text-blue-800 flex items-center gap-1"
                            >
                              <Plus className="h-3.5 w-3.5" />
                              <span>Add Teammate</span>
                            </button>
                          )}
                        </div>

                        {teammates.map((tm, idx) => (
                          <div key={tm.id} className="flex flex-wrap items-center gap-2">
                            <input
                              type="text"
                              placeholder={`Teammate ${idx + 2} Name`}
                              value={tm.name}
                              onChange={(e) => handleUpdateTeammate(idx, "name", e.target.value)}
                              className="min-w-0 flex-1 basis-40 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-slate-900 placeholder-slate-500 focus:border-blue-600 focus:bg-white focus:outline-none"
                            />
                            <input
                              type="email"
                              placeholder={`Teammate ${idx + 2} Email`}
                              value={tm.email}
                              onChange={(e) => handleUpdateTeammate(idx, "email", e.target.value)}
                              className="min-w-0 flex-1 basis-40 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-slate-900 placeholder-slate-500 focus:border-blue-600 focus:bg-white focus:outline-none"
                            />
                            {teammates.length > 1 && (
                              <button
                                type="button"
                                onClick={() => handleRemoveTeammate(idx)}
                                className="p-2 text-slate-500 hover:text-rose-600"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Paid Event UTR Input */}
                    {currentEvent.isPaid && (
                      <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2.5">
                        <div className="flex justify-between items-center text-sm">
                          <span className="text-slate-700 font-medium">Registration Fee</span>
                          <span className="font-extrabold text-lg text-blue-950">₹{currentEvent.ticketPrice}</span>
                        </div>
                        <div className="text-xs text-slate-600">
                          Pay via UPI ID: <span className="text-blue-600 font-bold tabular-nums">{currentEvent.upiId || "Contact organizer for UPI"}</span>
                        </div>
                        <div className="pt-1">
                          <label className="text-xs text-slate-700 font-medium">12-Digit Bank UTR / Reference ID</label>
                          <input
                            type="text"
                            required
                            minLength={6}
                            placeholder="e.g. 432190887123"
                            value={utrNumber}
                            onChange={(e) => setUtrNumber(e.target.value)}
                            className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-slate-900 tabular-nums focus:border-blue-600 focus:outline-none"
                          />
                        </div>
                      </div>
                    )}

                    {registerError && (
                      <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
                        {registerError}
                      </p>
                    )}

                    <button
                      type="submit"
                      disabled={isRegistering || isRegistrationClosed}
                      className="w-full rounded-xl bg-blue-600 py-3.5 text-sm sm:text-base font-bold text-white hover:bg-blue-700 transition shadow-sm min-h-[44px] disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {isRegistrationClosed
                        ? "Registration Is Closed"
                        : isRegistering
                        ? "Registering..."
                        : "Register and get pass"}
                    </button>
                  </form>
                )}
              </>
            )}

            {activeTab === "submit" && (
              <div className="space-y-4">
                {!currentParticipant && (
                  <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div className="flex items-center gap-2 text-amber-900 font-medium">
                      <Lock className="h-4 w-4 text-amber-600 shrink-0" />
                      <span>
                        Sign in or create a free Participant Account to keep your phase submissions linked to your profile across devices.
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setAuthModalTab("signup");
                        setIsAuthModalOpen(true);
                      }}
                      className="rounded-xl bg-amber-400 px-3.5 py-2 font-bold text-slate-900 hover:bg-amber-300 transition shrink-0"
                    >
                      Sign Up / Log In
                    </button>
                  </div>
                )}

                {isSubSubmitted && (
                  <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-xs text-emerald-800 flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 flex-shrink-0 text-emerald-600" />
                    <span>
                      Submission links saved for{" "}
                      <strong>{selectedPhaseObj?.title || "Phase Deliverable"}</strong>!
                    </span>
                  </div>
                )}

                {eventPhases.length === 0 ? (
                  <div className="rounded-3xl border border-blue-100 bg-white p-8 text-center space-y-2 shadow-sm">
                    <ListChecks className="h-8 w-8 text-blue-500 mx-auto" />
                    <h3 className="font-extrabold tracking-tight text-xl text-blue-950">
                      No Submission Phases Published Yet
                    </h3>
                    <p className="text-xs sm:text-sm text-slate-600 max-w-md mx-auto">
                      The organizer has not created submission phases for {currentEvent.title} yet. Once phases and instructions are configured, each phase will appear here for link submission.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {/* Organizer-Defined Phases Selector & Instructions */}
                    <div className="space-y-3">
                      {eventPhases.map((phase, idx) => {
                        const isSelected = selectedPhaseObj?.id === phase.id;
                        const existingForPhase = submissions.find(
                          (s) =>
                            s.eventId === currentEvent.id &&
                            (s.phaseId ? s.phaseId === phase.id : s.phase === phase.order) &&
                            (!currentParticipant ||
                              s.participantId === currentParticipant.id ||
                              myEnrolledEventTeams.some((t) => t.id === s.teamId))
                        );

                        return (
                          <div
                            key={phase.id}
                            onClick={() => setActivePhaseId(phase.id)}
                            className={`rounded-2xl border p-4 sm:p-5 space-y-2.5 cursor-pointer transition shadow-xs ${
                              isSelected
                                ? "border-blue-600 bg-blue-50/40 ring-2 ring-blue-600/15"
                                : "border-slate-200 bg-white hover:border-blue-300"
                            }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="rounded-md bg-blue-600 text-white px-2.5 py-0.5 text-xs font-bold">
                                  Phase {idx + 1}
                                </span>
                                <h4 className="font-extrabold tracking-tight text-lg text-blue-950">
                                  {phase.title}
                                </h4>
                              </div>

                              <div className="flex items-center gap-2">
                                {phase.deadline && (() => {
                                  const countdown = formatPhaseDeadlineCountdown(phase.deadline);
                                  return (
                                    <span
                                      className={`inline-flex items-center gap-1 rounded-md px-2.5 py-0.5 text-xs font-semibold ${
                                        countdown?.isExpired
                                          ? "bg-rose-50 text-rose-700 border border-rose-200"
                                          : countdown?.isUrgent
                                          ? "bg-amber-50 text-amber-800 border border-amber-200"
                                          : "bg-slate-100 text-slate-600"
                                      }`}
                                    >
                                      <ClockIcon className="h-3 w-3 text-blue-500" />
                                      <span>
                                        {countdown ? `${countdown.label} · ` : "Due "}
                                        {new Date(phase.deadline).toLocaleDateString()}
                                      </span>
                                    </span>
                                  );
                                })()}
                                {existingForPhase ? (
                                  <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-xs font-bold text-emerald-700">
                                    <CheckCircle2 className="h-3 w-3" />
                                    Submitted
                                  </span>
                                ) : (
                                  <span className="rounded-md bg-amber-50 border border-amber-200 px-2.5 py-0.5 text-xs font-semibold text-amber-700">
                                    Open
                                  </span>
                                )}
                              </div>
                            </div>

                            <p className="text-xs sm:text-sm text-slate-700 leading-relaxed whitespace-pre-line">
                              {phase.instructions}
                            </p>

                            {existingForPhase && (
                              <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-3 text-xs">
                                <span className="font-semibold text-slate-500">
                                  Last Submitted ({existingForPhase.teamName}):
                                </span>
                                {existingForPhase.githubRepoUrl && (
                                  <a
                                    href={existingForPhase.githubRepoUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    onClick={(e) => e.stopPropagation()}
                                    className="inline-flex items-center gap-1 text-blue-600 font-semibold hover:underline"
                                  >
                                    <Github className="h-3 w-3" />
                                    <span>Repo Link</span>
                                    <ExternalLink className="h-2.5 w-2.5" />
                                  </a>
                                )}
                                {existingForPhase.liveDemoUrl && (
                                  <a
                                    href={existingForPhase.liveDemoUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    onClick={(e) => e.stopPropagation()}
                                    className="inline-flex items-center gap-1 text-emerald-600 font-semibold hover:underline"
                                  >
                                    <Globe className="h-3 w-3" />
                                    <span>Live Demo</span>
                                    <ExternalLink className="h-2.5 w-2.5" />
                                  </a>
                                )}
                                {existingForPhase.presentationDeckUrl && (
                                  <a
                                    href={existingForPhase.presentationDeckUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    onClick={(e) => e.stopPropagation()}
                                    className="inline-flex items-center gap-1 text-amber-700 font-semibold hover:underline"
                                  >
                                    <FileText className="h-3 w-3" />
                                    <span>Deck / Docs</span>
                                    <ExternalLink className="h-2.5 w-2.5" />
                                  </a>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {/* Submission Link Form for Selected Phase */}
                    {selectedPhaseObj && (
                      <form
                        onSubmit={handleSubmitMilestone}
                        className="rounded-3xl border border-blue-100 bg-white p-5 sm:p-7 space-y-4 text-sm shadow-sm"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                          <h3 className="font-extrabold tracking-tight text-lg sm:text-xl text-blue-950">
                            Submit Links: {selectedPhaseObj.title}
                          </h3>
                          <span className="text-xs font-semibold text-blue-600">
                            Phase {selectedPhaseObj.order} of {eventPhases.length}
                          </span>
                        </div>

                        {myEnrolledEventTeams.length > 0 ? (
                          <div>
                            <label className="text-slate-700 font-medium">
                              Select Your Registered Squad
                            </label>
                            <select
                              value={submitTeam?.id}
                              onChange={(e) => setSelectedSubmitTeamId(e.target.value)}
                              className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
                            >
                              {myEnrolledEventTeams.map((tm) => (
                                <option key={tm.id} value={tm.id}>
                                  {tm.teamName} ({tm.ticketId})
                                </option>
                              ))}
                            </select>
                          </div>
                        ) : (
                          <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                            Register your squad for this event first, or sign in with an email that is on the squad.
                          </p>
                        )}

                        <div>
                          <label className="text-slate-700 font-medium">
                            Deliverable Title / Problem Summary
                          </label>
                          <input
                            type="text"
                            required
                            placeholder="e.g. Distributed Sensor Telemetry"
                            value={subProblem}
                            onChange={(e) => setSubProblem(e.target.value)}
                            className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
                          />
                        </div>

                        <div>
                          <label className="text-slate-700 font-medium flex items-center gap-1.5">
                            <Github className="h-3.5 w-3.5 text-slate-500" />
                            <span>
                              GitHub / Code Repository Link{" "}
                              {selectedPhaseObj.requireGithub ? "(Required)" : "(Optional)"}
                            </span>
                          </label>
                          <input
                            type="url"
                            required={Boolean(selectedPhaseObj.requireGithub)}
                            placeholder="https://github.com/my-org/my-project"
                            value={subGithub}
                            onChange={(e) => setSubGithub(e.target.value)}
                            className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
                          />
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="text-slate-700 font-medium flex items-center gap-1.5">
                              <Globe className="h-3.5 w-3.5 text-slate-500" />
                              <span>
                                Live Demo URL{" "}
                                {selectedPhaseObj.requireDemo ? "(Required)" : "(Optional)"}
                              </span>
                            </label>
                            <input
                              type="url"
                              required={Boolean(selectedPhaseObj.requireDemo)}
                              placeholder="https://my-demo.vercel.app"
                              value={subDemo}
                              onChange={(e) => setSubDemo(e.target.value)}
                              className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
                            />
                          </div>

                          <div>
                            <label className="text-slate-700 font-medium flex items-center gap-1.5">
                              <FileText className="h-3.5 w-3.5 text-slate-500" />
                              <span>
                                Pitch Deck / Document Link{" "}
                                {selectedPhaseObj.requireDeck ? "(Required)" : "(Optional)"}
                              </span>
                            </label>
                            <input
                              type="url"
                              required={Boolean(selectedPhaseObj.requireDeck)}
                              placeholder="https://slides.com/my-deck"
                              value={subDeck}
                              onChange={(e) => setSubDeck(e.target.value)}
                              className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="text-slate-700 font-medium">
                            Phase Submission Notes (Optional)
                          </label>
                          <textarea
                            rows={2}
                            placeholder="Summarize what your squad completed for this phase..."
                            value={subNotes}
                            onChange={(e) => setSubNotes(e.target.value)}
                            className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
                          />
                        </div>

                        {isSubmissionWaiting && (
                          <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                            You are offline or the server is busy. Your links are kept on this device and will be sent.
                          </p>
                        )}
                        {submitMessage && (
                          <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                            {submitMessage}
                          </p>
                        )}

                        <button
                          type="submit"
                          disabled={!submitTeam || isPhaseClosed}
                          className="w-full rounded-xl bg-blue-600 py-3.5 text-sm sm:text-base font-bold text-white hover:bg-blue-700 transition shadow-sm min-h-[44px] disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          {isPhaseClosed
                            ? "This Phase Is Closed"
                            : `Submit Links for Phase ${selectedPhaseObj.order}`}
                        </button>
                      </form>
                    )}
                  </div>
                )}
              </div>
            )}

            {activeTab === "community" && (
              <StudentCommunityHub
                event={currentEvent}
                enrolledTeams={myEnrolledEventTeams}
                isSignedIn={Boolean(currentParticipant)}
                onSignIn={() => {
                  setAuthModalTab("signup");
                  setIsAuthModalOpen(true);
                }}
                defaultName={currentParticipant?.name || leaderName}
                defaultEmail={currentParticipant?.email || leaderEmail}
                defaultCollege={currentParticipant?.college || collegeName}
              />
            )}
          </div>

          {/* What the student is about to get. Hidden once the real pass is on screen. */}
          {activeTab !== "community" && !(activeTab === "register" && issuedTicket) && (
            <aside className="mx-auto w-full max-w-sm lg:sticky lg:top-20 lg:col-span-5">
              <h3 className="mb-3 text-base font-semibold">
                {activeTab === "register" ? "Your pass will look like this" : "What you are sending"}
              </h3>
              {activeTab === "register" ? renderWalletPassContent(true) : renderSubmissionSummary()}
            </aside>
          )}
        </div>
      </div>
    </div>
  );
};
