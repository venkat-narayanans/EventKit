"use client";

import { QrCode, TriangleAlert, X } from "lucide-react";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { isAdmitted } from "@/lib/eventStage";
import { mayEnter } from "@/lib/teamFee";
import { useStore, getOrganizerEvents, getNormalizedTeamMembers } from "@/lib/store";
import { pushAppUrl } from "@/lib/navigation";
import { evaluateGateScan, GateScanResult, verifyTicketQrPayload } from "@/lib/qr";
import { hasPermission } from "@/lib/permissions";
import { loadLocalStationState } from "@/lib/stationMode";
import {
  decodeQrFromImageDataUrl,
  decodeQrFromImageFile,
  decodeQrFromVideoFrame,
} from "@/lib/qrScanner";
import {
  captureQrImageWithNativeCamera,
  ensureNativeCameraPermission,
  isNativeMobileApp,
  triggerScanHaptic,
} from "@/lib/mobileNative";
import { Avatar, btn, field, Figures, PageHeader, PresentButton, Tabs, Tick } from "./ui";

function playScanTone(kind: "success" | "warning" | "error") {
  if (typeof window === "undefined") return;
  try {
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = kind === "error" ? "sawtooth" : "sine";
    osc.frequency.value = kind === "success" ? 880 : kind === "warning" ? 520 : 240;
    gain.gain.value = 0.08;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + (kind === "error" ? 0.22 : 0.14));
  } catch {
    // Ignore audio context restrictions
  }
}

/** The four corners of the camera frame, with a line that sweeps while the camera looks for a code. */
const Viewfinder: React.FC<{ still?: boolean }> = ({ still }) => (
  <>
    {["left-0 top-0 rounded-tl-2xl border-l-4 border-t-4", "right-0 top-0 rounded-tr-2xl border-r-4 border-t-4", "bottom-0 left-0 rounded-bl-2xl border-b-4 border-l-4", "bottom-0 right-0 rounded-br-2xl border-b-4 border-r-4"].map(
      (corner) => (
        <span key={corner} className={`absolute border-amber-400 ${still ? "h-7 w-7" : "h-11 w-11"} ${corner}`} />
      )
    )}
    {!still && <span className="ws-sweep absolute inset-x-4 top-3 h-0.5 rounded-full bg-amber-400" />}
  </>
);

export const GateScannerPage: React.FC = () => {
  const {
    events,
    teams,
    checkpoints,
    checkpointScans,
    offlineScanQueue,
    ensureDefaultCheckpointsForEvent,
    recordCheckpointQrScan,
    syncOfflineScanQueue,
    selectedEventId,
    setSelectedEventId,
    currentUser,
    checkInTeamMembers,
    toggleMemberPresence,
    setActiveSection,
  } = useStore();

  const myEvents = useMemo(
    () => getOrganizerEvents(events, currentUser),
    [events, currentUser]
  );
  const stationRole = loadLocalStationState().role;
  const canOpenNameList =
    hasPermission(currentUser, "name_list", stationRole) ||
    hasPermission(currentUser, "on_spot_register", stationRole) ||
    hasPermission(currentUser, "manage_events", stationRole);
  const myEventIds = useMemo(
    () => new Set(myEvents.map((e) => e.id)),
    [myEvents]
  );
  const myTeams = useMemo(
    () => teams.filter((t) => myEventIds.has(t.eventId)),
    [teams, myEventIds]
  );

  // Filter scope: specific event ID or "all"
  const [scopeEventId, setScopeEventId] = useState<string>(
    selectedEventId || myEvents[0]?.id || "all"
  );
  const activeEvent =
    scopeEventId !== "all" ? myEvents.find((e) => e.id === scopeEventId) : myEvents[0];

  const [selectedCheckpointId, setSelectedCheckpointId] = useState<string>("");
  const [scanInput, setScanInput] = useState("");
  const [outcome, setOutcome] = useState<
    | (GateScanResult & {
        checkpointName?: string;
        previousScannedAt?: string;
        queuedOffline?: boolean;
      })
    | null
  >(null);
  const [inspectedTeamId, setInspectedTeamId] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== "undefined" ? navigator.onLine : true
  );
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const ids = scopeEventId === "all" ? Array.from(myEventIds) : activeEvent ? [activeEvent.id] : [];
    ids.forEach((id) => ensureDefaultCheckpointsForEvent(id));
  }, [activeEvent, scopeEventId, myEventIds, ensureDefaultCheckpointsForEvent]);

  const activeCheckpoints = useMemo(() => {
    const targetIds = scopeEventId === "all" ? myEventIds : new Set([scopeEventId]);
    let list = checkpoints.filter((c) => targetIds.has(c.eventId));
    if (
      currentUser?.accountRole === "volunteer" &&
      currentUser.assignedCheckpointIds &&
      currentUser.assignedCheckpointIds.length > 0
    ) {
      const allowedCp = new Set(currentUser.assignedCheckpointIds);
      list = list.filter((c) => allowedCp.has(c.id));
    }
    return list;
  }, [checkpoints, scopeEventId, myEventIds, currentUser]);

  const currentCheckpoint =
    activeCheckpoints.find((c) => c.id === selectedCheckpointId) || activeCheckpoints[0];

  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      const res = syncOfflineScanQueue();
      if (res.syncedCount > 0) {
        setSyncMessage(`Sent ${res.syncedCount} saved scan(s).`);
        setTimeout(() => setSyncMessage(null), 4000);
      }
    };
    const onOffline = () => setIsOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [syncOfflineScanQueue]);

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }, []);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  const processTicketScan = useCallback(
    (rawPayload: string) => {
      // The squad of the pass before this one must not stay on screen under a new answer.
      setInspectedTeamId(null);
      const chosen = currentCheckpoint;
      if (chosen) {
        // With "All events", a pass counts at the point of the same name in its own event.
        const pass = scopeEventId === "all" ? verifyTicketQrPayload(rawPayload) : null;
        const passEventId = pass?.valid
          ? myTeams.find((t) => t.ticketId.toUpperCase() === (pass.ticketId || "").toUpperCase())?.eventId
          : undefined;
        const currentCheckpoint =
          passEventId && passEventId !== chosen.eventId
            ? activeCheckpoints.find((c) => c.eventId === passEventId && c.name === chosen.name) || chosen
            : chosen;
        const cpRes = recordCheckpointQrScan({
          checkpointId: currentCheckpoint.id,
          rawPayload,
          isOnline,
        });

        if (cpRes.status === "success" && cpRes.team) {
          if (currentCheckpoint.type === "entry") {
            checkInTeamMembers(cpRes.team.id);
          }
          setInspectedTeamId(cpRes.team.id);
          playScanTone("success");
          void triggerScanHaptic("success");
          setOutcome({
            status: "success",
            teamId: cpRes.team.id,
            teamName: cpRes.team.teamName,
            ticketId: cpRes.team.ticketId,
            collegeName: cpRes.team.collegeName,
            memberCount: getNormalizedTeamMembers(cpRes.team).length,
            message: cpRes.queuedOffline
              ? `Checked in at ${currentCheckpoint.name}. It is saved here and sent when you are back online.`
              : cpRes.message,
            checkpointName: currentCheckpoint.name,
            queuedOffline: cpRes.queuedOffline,
          });
          return;
        }

        if (cpRes.status === "already_claimed" && cpRes.team) {
          setInspectedTeamId(cpRes.team.id);
          playScanTone("warning");
          void triggerScanHaptic("warning");
          setOutcome({
            status: "already_checked_in",
            teamId: cpRes.team.id,
            teamName: cpRes.team.teamName,
            ticketId: cpRes.team.ticketId,
            message: cpRes.message,
            checkpointName: currentCheckpoint.name,
            previousScannedAt: cpRes.previousScannedAt,
          });
          return;
        }

        if (cpRes.status === "payment_pending" && cpRes.team) {
          playScanTone("warning");
          void triggerScanHaptic("warning");
          setOutcome({
            status: "payment_pending",
            teamName: cpRes.team.teamName,
            ticketId: cpRes.team.ticketId,
            message: cpRes.message,
            checkpointName: currentCheckpoint.name,
          });
          return;
        }

        playScanTone("error");
        void triggerScanHaptic("error");
        setOutcome({
          status: "invalid",
          message: cpRes.message,
          checkpointName: currentCheckpoint.name,
        });
        return;
      }

      const targetEventId = scopeEventId === "all" ? undefined : scopeEventId;
      const result = evaluateGateScan(
        rawPayload,
        myTeams,
        targetEventId,
        activeEvent?.title
      );

      if (result.status === "success") {
        checkInTeamMembers(result.teamId);
        setInspectedTeamId(result.teamId);
        playScanTone("success");
        void triggerScanHaptic("success");
      } else if (result.status === "already_checked_in") {
        setInspectedTeamId(result.teamId);
        playScanTone("warning");
        void triggerScanHaptic("warning");
      } else {
        playScanTone("error");
        void triggerScanHaptic("error");
      }

      setOutcome(result);
    },
    [
      currentCheckpoint,
      recordCheckpointQrScan,
      isOnline,
      scopeEventId,
      myTeams,
      activeCheckpoints,
      activeEvent?.title,
      checkInTeamMembers,
    ]
  );

  // Keep a ref to latest processTicketScan so the RAF loop sees latest store state
  const processScanRef = useRef(processTicketScan);
  useEffect(() => {
    processScanRef.current = processTicketScan;
  }, [processTicketScan]);

  const handleStartCamera = async () => {
    setCameraError(null);

    if (isNativeMobileApp()) {
      const granted = await ensureNativeCameraPermission();
      if (!granted) {
        setCameraError(
          "The camera is blocked. Allow it in your phone settings, or type the pass number."
        );
        return;
      }
    }

    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia
    ) {
      if (isNativeMobileApp()) {
        const photoDataUrl = await captureQrImageWithNativeCamera();
        if (photoDataUrl) {
          const decoded = await decodeQrFromImageDataUrl(photoDataUrl);
          if (decoded) {
            processScanRef.current(decoded);
            return;
          }
          setCameraError("No QR code in that photo. Move closer and try again.");
          return;
        }
      }
      setCameraError(
        "The live camera needs a secure (https) address. Use a photo, or type the pass number."
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
        audio: false,
      });
      // The permission question can be answered after the page was left.
      if (!videoRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;
      setCameraActive(true);

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }

      const scanFrame = () => {
        if (!streamRef.current || !videoRef.current || !canvasRef.current) return;
        const decoded = decodeQrFromVideoFrame(videoRef.current, canvasRef.current);
        if (decoded) {
          processScanRef.current(decoded);
          stopCamera();
          return;
        }
        rafRef.current = requestAnimationFrame(scanFrame);
      };

      rafRef.current = requestAnimationFrame(scanFrame);
    } catch {
      setCameraError(
        "The camera is not available. Use a photo, or type the pass number."
      );
      stopCamera();
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setCameraError(null);

    try {
      const decoded = await decodeQrFromImageFile(file);
      if (!decoded) {
        setInspectedTeamId(null);
        setOutcome({
          status: "invalid",
          message: "No QR code in that photo. Try a clearer one, or type the pass number.",
        });
        return;
      }
      processTicketScan(decoded);
    } catch {
      setInspectedTeamId(null);
      setOutcome({
        status: "invalid",
        message: "That image could not be read.",
      });
    }
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!scanInput.trim()) return;
    processTicketScan(scanInput.trim());
    setScanInput("");
  };

  const scopedTeams = myTeams.filter(
    (t) => isAdmitted(t) && (scopeEventId === "all" || t.eventId === scopeEventId)
  );
  const checkedInTeamsCount = scopedTeams.filter((t) => t.checkedIn).length;
  const totalMembersCount = scopedTeams.reduce(
    (acc, t) => acc + getNormalizedTeamMembers(t).length,
    0
  );
  const presentMembersCount = scopedTeams.reduce(
    (acc, t) =>
      acc + getNormalizedTeamMembers(t).filter((m) => Boolean(m.present)).length,
    0
  );

  const inspectedTeam = inspectedTeamId
    ? myTeams.find((t) => t.id === inspectedTeamId) || null
    : null;
  const inspectedEvent = inspectedTeam
    ? myEvents.find((e) => e.id === inspectedTeam.eventId)
    : undefined;
  const inspectedMembers = inspectedTeam
    ? getNormalizedTeamMembers(inspectedTeam)
    : [];

  const recentCheckedTeams = scopedTeams
    .filter((t) => t.checkedIn)
    .sort((a, b) => (b.checkedInAt || "").localeCompare(a.checkedInAt || ""))
    .slice(0, 6);

  const openNameList = () => {
    const targetEvent = scopeEventId !== "all" ? scopeEventId : undefined;
    if (targetEvent) setSelectedEventId(targetEvent);
    setActiveSection("events");
    pushAppUrl({ view: "dashboard", section: "events", eventId: targetEvent });
  };

  const good = outcome?.status === "success";
  const warn = outcome?.status === "already_checked_in" || outcome?.status === "payment_pending";

  return (
    <div className="space-y-8">
      <PageHeader title="Check-in" text="Choose a point, then scan a squad&apos;s pass. It works without internet too.">
        <div className="w-52">
        <select
          aria-label="Which event"
          value={scopeEventId}
          onChange={(e) => {
            setScopeEventId(e.target.value);
            if (e.target.value !== "all") setSelectedEventId(e.target.value);
          }}
          className={`${field} truncate`}
        >
          <option value="all">All events</option>
          {myEvents.map((ev) => (
            <option key={ev.id} value={ev.id}>
              {ev.title}
            </option>
          ))}
        </select>
        </div>
        {canOpenNameList && (
          <button type="button" onClick={openNameList} className={btn.secondary}>
            Name list
          </button>
        )}
      </PageHeader>

      {(!isOnline || offlineScanQueue.length > 0 || syncMessage) && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-amber-50 px-5 py-3 text-sm text-slate-900">
          <span>
            {syncMessage
              ? syncMessage
              : `${isOnline ? "" : "No internet. Keep scanning. "}${offlineScanQueue.length} ${
                  offlineScanQueue.length === 1 ? "scan is" : "scans are"
                } saved on this device.`}
          </span>
          {offlineScanQueue.length > 0 && isOnline && (
            <button
              type="button"
              onClick={() => {
                const res = syncOfflineScanQueue();
                setSyncMessage(
                  `Sent ${res.syncedCount} saved scan(s)${
                    res.skippedDuplicates > 0 ? ` (${res.skippedDuplicates} duplicates skipped)` : ""
                  }.`
                );
                setTimeout(() => setSyncMessage(null), 4000);
              }}
              className={btn.secondary}
            >
              Send now
            </button>
          )}
        </div>
      )}

      {activeCheckpoints.length > 0 && (
        <Tabs
          label="Check-in point"
          value={currentCheckpoint?.id ?? ""}
          onChange={(id) => {
            setSelectedCheckpointId(id);
            setOutcome(null);
          }}
          items={activeCheckpoints
            // Several events have a "Main Entry". One button stands for all of them.
            .filter((cp, i, all) => all.findIndex((c) => c.name === cp.name) === i)
            .map((cp) => {
              const ids = activeCheckpoints.filter((c) => c.name === cp.name).map((c) => c.id);
              return { id: cp.id, label: cp.name, count: checkpointScans.filter((s) => ids.includes(s.checkpointId)).length };
            })}
        />
      )}

      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-2 lg:gap-12">
        <div className="min-w-0 space-y-5">
          {/* The video element stays mounted, because the camera attaches to it. */}
          <div className="relative flex min-h-[300px] flex-col items-center justify-center overflow-hidden rounded-3xl bg-slate-900 sm:min-h-[360px]">
            <video
              ref={videoRef}
              className={`h-[300px] w-full object-cover sm:h-[360px] ${cameraActive ? "block" : "hidden"}`}
              muted
              playsInline
              autoPlay
            />
            <canvas ref={canvasRef} className="hidden" />

            {cameraActive ? (
              <>
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <div className="relative h-48 w-48 rounded-3xl shadow-[0_0_0_9999px_rgba(2,6,23,0.45)]">
                    <Viewfinder />
                  </div>
                </div>
                <button
                  type="button"
                  onClick={stopCamera}
                  className="ws-press absolute bottom-4 min-h-11 rounded-lg bg-white px-5 text-sm font-semibold text-slate-900 hover:bg-slate-100"
                >
                  Stop camera
                </button>
              </>
            ) : (
              <div className="flex flex-col items-center p-6 text-center">
                <div className="relative mb-5 flex h-28 w-28 items-center justify-center text-slate-600" aria-hidden="true">
                  <Viewfinder still />
                  <QrCode className="h-14 w-14" strokeWidth={1.25} />
                </div>
                <p className="text-lg font-semibold text-white">Point the camera at the QR code</p>
                <p className="mt-1 text-sm text-slate-300">One scan checks in the whole squad.</p>
                <div className="mt-6 flex flex-col justify-center gap-2 sm:flex-row">
                  <button
                    type="button"
                    onClick={handleStartCamera}
                    className="ws-press min-h-12 rounded-xl bg-amber-400 px-6 text-base font-semibold text-slate-900 hover:bg-amber-300"
                  >
                    Start camera
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="ws-press min-h-12 rounded-xl border border-slate-500 px-6 text-base font-semibold text-white hover:bg-slate-800"
                  >
                    Use a photo
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={handleFileUpload}
                    className="hidden"
                  />
                </div>
              </div>
            )}
          </div>

          {cameraError && (
            <p role="alert" className="rounded-2xl bg-amber-50 px-4 py-3 text-sm text-slate-900">
              {cameraError}
            </p>
          )}
          {typeof window !== "undefined" && !window.isSecureContext && (
            <p className="rounded-2xl bg-amber-50 px-4 py-3 text-sm text-slate-900">
              The live camera needs a secure (https) address. Choose Use a photo instead.
            </p>
          )}

          <form onSubmit={handleManualSubmit}>
            <label htmlFor="pass-number" className="text-sm text-slate-600">
              Or type the pass number
            </label>
            <div className="mt-1.5 flex gap-2">
              <input
                id="pass-number"
                type="text"
                value={scanInput}
                onChange={(e) => setScanInput(e.target.value)}
                placeholder="CF-TKT-"
                autoCapitalize="characters"
                autoComplete="off"
                className={field}
              />
              <button type="submit" className={`${btn.primary} shrink-0`}>
                Check in
              </button>
            </div>
          </form>
        </div>

        <div className="min-w-0 space-y-8">
          {outcome && (
            <div
              role="status"
              key={`${outcome.status}-${outcome.message}`}
              className={`ws-window rounded-3xl p-5 sm:p-6 ${
                good ? "bg-emerald-600 text-white" : warn ? "bg-amber-400 text-slate-900" : "bg-rose-700 text-white"
              }`}
            >
              <div className="flex items-center gap-4">
              <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full ${warn ? "bg-slate-900/10" : "bg-white/20"}`}>
                {good ? <Tick className="h-7 w-7" /> : warn ? <TriangleAlert className="h-6 w-6" /> : <X className="h-7 w-7" />}
              </span>
              <div className="min-w-0">
              <p className="text-2xl font-semibold leading-tight tracking-[-0.02em] [overflow-wrap:anywhere]">
                {good
                  ? outcome.teamName
                  : outcome.status === "already_checked_in"
                  ? `${outcome.teamName}, already scanned`
                  : outcome.status === "payment_pending"
                  ? `${outcome.teamName}, payment not confirmed`
                  : "Pass not recognised"}
              </p>
              <p className="mt-1 text-sm [overflow-wrap:anywhere]">{outcome.message}</p>
              </div>
              </div>
              {!cameraActive && (
                <button
                  type="button"
                  onClick={handleStartCamera}
                  className="ws-press mt-4 min-h-10 rounded-lg bg-white px-4 text-sm font-semibold text-slate-900 hover:bg-slate-100"
                >
                  Scan next pass
                </button>
              )}
            </div>
          )}

          {inspectedTeam && (
            <section className="ws-panel p-5">
              <div className="flex items-baseline justify-between gap-3">
                <h2 className="truncate text-lg font-semibold">{inspectedTeam.teamName}</h2>
                <span className="shrink-0 text-sm tabular-nums text-slate-600">
                  {inspectedMembers.filter((m) => m.present).length} of {inspectedMembers.length} present
                </span>
              </div>
              <p className="text-sm text-slate-600 [overflow-wrap:anywhere]">
                {inspectedTeam.collegeName}, {inspectedTeam.ticketId}
              </p>
              <ul className="mt-3 divide-y divide-slate-200 border-t border-slate-200">
                {inspectedMembers.map((member) => (
                  <li key={member.id} className="flex items-center justify-between gap-3 py-3 text-sm">
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-slate-900">{member.name}</p>
                      <p className="truncate text-slate-600">{member.role === "lead" ? "Team lead" : member.email}</p>
                    </div>
                    <PresentButton
                      present={Boolean(member.present)}
                      isUnpaid={!mayEnter(inspectedTeam)}
                      name={member.name}
                      onToggle={() => toggleMemberPresence(inspectedTeam.id, member.id)}
                    />
                  </li>
                ))}
              </ul>
            </section>
          )}

          <Figures
            id={`gate-${scopeEventId}`}
            items={[
              { label: "Squads checked in", value: checkedInTeamsCount, note: `of ${scopedTeams.length}`, of: scopedTeams.length },
              { label: "People present", value: presentMembersCount, note: `of ${totalMembersCount}`, of: totalMembersCount },
            ]}
          />

          {recentCheckedTeams.length > 0 ? (
            <section>
              <h2 className="text-lg font-semibold">Last checked in</h2>
              <ul className="ws-panel mt-3 divide-y divide-slate-200 overflow-hidden">
                {recentCheckedTeams.map((tm) => {
                  const members = getNormalizedTeamMembers(tm);
                  return (
                    <li key={tm.id}>
                      <button
                        type="button"
                        onClick={() => setInspectedTeamId(tm.id)}
                        className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm transition-colors duration-100 hover:bg-slate-50"
                      >
                        <Avatar name={tm.teamName} />
                        <span className="truncate font-semibold">{tm.teamName}</span>
                        <span className="ml-auto shrink-0 tabular-nums text-slate-600">
                          {members.filter((m) => m.present).length} of {members.length} present
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : (
            <p className="text-sm text-slate-600">No scans yet. The squad appears here once you scan its pass.</p>
          )}
        </div>
      </div>
    </div>
  );
};
