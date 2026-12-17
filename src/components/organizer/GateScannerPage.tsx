"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useStore, getOrganizerEvents, getNormalizedTeamMembers } from "@/lib/store";
import { pushAppUrl } from "@/lib/navigation";
import { evaluateGateScan, GateScanResult } from "@/lib/qr";
import { hasPermission } from "@/lib/permissions";
import { loadLocalStationState } from "@/lib/stationMode";
import { LiquidStatOrb } from "./LiquidStatOrb";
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
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  Camera,
  CheckCircle2,
  Crown,
  ImagePlus,
  ScanLine,
  ShieldAlert,
  Ticket,
  User,
  UserCheck,
  Users,
  VideoOff,
  Wifi,
  WifiOff,
  RefreshCw,
  Layers,
} from "lucide-react";
import {
  Menubar,
  MenubarContent,
  MenubarItem,
  MenubarMenu,
  MenubarRadioGroup,
  MenubarRadioItem,
  MenubarTrigger,
} from "@/components/ui/menubar";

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
    if (activeEvent?.id) {
      ensureDefaultCheckpointsForEvent(activeEvent.id);
    }
  }, [activeEvent?.id, ensureDefaultCheckpointsForEvent]);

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
        setSyncMessage(`Synced ${res.syncedCount} offline queued scan(s) cleanly.`);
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
      if (currentCheckpoint) {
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
              ? `${cpRes.team.teamName} queued offline for ${currentCheckpoint.name}. Will auto-sync on reconnect.`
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
          "Camera permission was denied. Enable Camera access in device Settings or enter the Admit Token manually."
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
          setCameraError("No QR code detected in captured photo. Try again closer to the pass.");
          return;
        }
      }
      setCameraError(
        "Live camera stream requires HTTPS or localhost. Use 'Take / Upload QR Photo' or enter the Admit Token below."
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
        audio: false,
      });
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
        "Camera permission denied or unavailable. Use 'Take / Upload QR Photo' or enter the Admit Token manually."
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
        setOutcome({
          status: "invalid",
          message: "No QR code detected inside the selected photo. Try a clearer crop or enter the Admit Token.",
        });
        return;
      }
      processTicketScan(decoded);
    } catch {
      setOutcome({
        status: "invalid",
        message: "Could not read image file for QR verification.",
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
    (t) => scopeEventId === "all" || t.eventId === scopeEventId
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
    .slice(0, 6);

  return (
    <div className="space-y-6 py-4 sm:py-6">
      {/* Header + Mobile-Ready Stats Strip */}
      <div className="rounded-3xl border border-blue-100 bg-white p-5 sm:p-6 shadow-sm space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 border border-blue-200 px-3 py-1 text-xs font-bold text-blue-700">
                <ScanLine className="h-3.5 w-3.5" />
                Mobile Gate Check-In
              </span>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold border ${
                  isOnline
                    ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                    : "bg-amber-50 text-amber-700 border-amber-200"
                }`}
              >
                {isOnline ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
                {isOnline ? "Online" : `Offline — ${offlineScanQueue.length} scans queued`}
              </span>
              {offlineScanQueue.length > 0 && isOnline && (
                <button
                  type="button"
                  onClick={() => {
                    const res = syncOfflineScanQueue();
                    setSyncMessage(
                      `Synced ${res.syncedCount} offline scan(s)${
                        res.skippedDuplicates > 0 ? ` (${res.skippedDuplicates} duplicates skipped)` : ""
                      }.`
                    );
                    setTimeout(() => setSyncMessage(null), 4000);
                  }}
                  className="inline-flex items-center gap-1 rounded-full bg-blue-600 px-3 py-1 text-xs font-bold text-white hover:bg-blue-700 transition"
                >
                  <RefreshCw className="h-3 w-3" />
                  <span>Sync {offlineScanQueue.length} Queued</span>
                </button>
              )}
              {!isOnline && offlineScanQueue.length > 0 && (
                <span className="rounded-full bg-amber-100 border border-amber-300 px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
                  Saved in IndexedDB
                </span>
              )}
            </div>
            <h1 className="font-extrabold tracking-tight text-2xl sm:text-3xl text-blue-950 uppercase tracking-wide">
              Multi-Checkpoint QR Scanner
            </h1>
            <p className="text-xs sm:text-sm text-slate-600">
              Select a checkpoint below (Entry, Meals, Swag) and scan squad QR passes—works cleanly offline with idempotent auto-sync.
            </p>
            {syncMessage && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800">
                {syncMessage}
              </div>
            )}
          </div>

          <Menubar>
            <MenubarMenu>
              <MenubarTrigger>
                <Ticket className="h-3.5 w-3.5 text-blue-600" />
                <span>
                  {scopeEventId === "all"
                    ? `All Events (${myTeams.length})`
                    : myEvents.find((ev) => ev.id === scopeEventId)?.title || "Event Scope"}
                </span>
              </MenubarTrigger>
              <MenubarContent align="end">
                <MenubarRadioGroup
                  value={scopeEventId}
                  onValueChange={(next) => {
                    setScopeEventId(next);
                    if (next !== "all") setSelectedEventId(next);
                  }}
                >
                  <MenubarRadioItem value="all">
                    All My Events ({myTeams.length} squads)
                  </MenubarRadioItem>
                  {myEvents.map((ev) => (
                    <MenubarRadioItem key={ev.id} value={ev.id}>
                      {ev.title}
                    </MenubarRadioItem>
                  ))}
                </MenubarRadioGroup>
              </MenubarContent>
            </MenubarMenu>

            {canOpenNameList && (
              <MenubarMenu>
                <MenubarTrigger>
                  <Users className="h-3.5 w-3.5 text-emerald-600" />
                  <span>Actions</span>
                </MenubarTrigger>
                <MenubarContent align="end">
                  <MenubarItem
                    onSelect={() => {
                      const targetEvent = scopeEventId !== "all" ? scopeEventId : undefined;
                      if (targetEvent) setSelectedEventId(targetEvent);
                      setActiveSection("events");
                      pushAppUrl({
                        view: "dashboard",
                        section: "events",
                        eventId: targetEvent,
                      });
                    }}
                  >
                    <Users className="h-4 w-4 text-blue-600" />
                    <span>Open Name List</span>
                  </MenubarItem>
                </MenubarContent>
              </MenubarMenu>
            )}
          </Menubar>
        </div>

        {/* Active Checkpoint Selector Strip */}
        {activeCheckpoints.length > 0 && (
          <div className="border-t border-slate-100 pt-4 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-slate-700 inline-flex items-center gap-1.5">
                <Layers className="h-3.5 w-3.5 text-blue-600" />
                Active Scan Checkpoint
              </span>
              {currentCheckpoint && (
                <span className="text-slate-500 font-medium tabular-nums">
                  {checkpointScans.filter((s) => s.checkpointId === currentCheckpoint.id).length}{" "}
                  claimed at {currentCheckpoint.name}
                </span>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              {activeCheckpoints.map((cp) => {
                const count = checkpointScans.filter((s) => s.checkpointId === cp.id).length;
                const active = currentCheckpoint?.id === cp.id;
                return (
                  <button
                    key={cp.id}
                    type="button"
                    onClick={() => {
                      setSelectedCheckpointId(cp.id);
                      setOutcome(null);
                    }}
                    className={`rounded-xl px-3.5 py-2 text-xs font-bold transition flex items-center gap-2 border ${
                      active
                        ? "bg-[#0B1120] text-white border-[#0B1120] shadow-xs"
                        : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-blue-50 hover:border-blue-200"
                    }`}
                  >
                    <span>{cp.name}</span>
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10px] tabular-nums ${
                        active ? "bg-blue-600 text-white" : "bg-white text-slate-600"
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Live Attendance Liquid Orbs */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 pt-4 border-t border-slate-100 place-items-center">
          <LiquidStatOrb
            size="sm"
            label="Squads Checked In"
            value={`${checkedInTeamsCount} / ${scopedTeams.length}`}
            progress={
              scopedTeams.length > 0
                ? Math.round((checkedInTeamsCount / scopedTeams.length) * 100)
                : 0
            }
            tone="blue"
          />

          <LiquidStatOrb
            size="sm"
            label="Members Present"
            value={`${presentMembersCount} / ${totalMembersCount}`}
            progress={
              totalMembersCount > 0
                ? Math.round((presentMembersCount / totalMembersCount) * 100)
                : 0
            }
            tone="emerald"
          />

          <div className="col-span-2 sm:col-span-1">
            <LiquidStatOrb
              size="sm"
              label="Awaiting Gate"
              value={Math.max(0, totalMembersCount - presentMembersCount)}
              progress={
                totalMembersCount > 0
                  ? Math.round(
                      (Math.max(0, totalMembersCount - presentMembersCount) /
                        totalMembersCount) *
                        100
                    )
                  : 0
              }
              tone="sky"
            />
          </div>
        </div>
      </div>

      {/* Main Mobile-First Grid: Scanner Left + Scanned Member Roster Right */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* LEFT COLUMN: Camera + Photo Upload + Manual Token Entry */}
        <div className="lg:col-span-6 space-y-5">
          <div className="rounded-3xl border border-blue-100 bg-white p-5 sm:p-6 shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-extrabold tracking-tight text-xl text-blue-950 uppercase tracking-wide">
                Scan Student Pass QR
              </h2>
              {cameraActive && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-xs font-bold text-emerald-700">
                  Camera On
                </span>
              )}
            </div>

            {/* Always-mounted Video Element + Canvas Decoder */}
            <div className="relative overflow-hidden rounded-2xl border-2 border-dashed border-slate-300 bg-slate-950/95 min-h-[260px] flex flex-col items-center justify-center">
              <video
                ref={videoRef}
                className={`w-full h-72 object-cover ${cameraActive ? "block" : "hidden"}`}
                muted
                playsInline
                autoPlay
              />
              <canvas ref={canvasRef} className="hidden" />

              {cameraActive ? (
                <>
                  {/* Viewfinder Reticle Overlay */}
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                    <div className="h-44 w-44 rounded-2xl border-2 border-emerald-400 shadow-[0_0_0_9999px_rgba(2,6,23,0.45)]" />
                  </div>
                  <button
                    type="button"
                    onClick={stopCamera}
                    className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs sm:text-sm font-bold text-white shadow-lg hover:bg-rose-700 transition"
                  >
                    <VideoOff className="h-4 w-4" />
                    <span>Stop Camera</span>
                  </button>
                </>
              ) : (
                <div className="p-6 text-center space-y-4 max-w-sm">
                  <div className="mx-auto h-14 w-14 rounded-2xl bg-blue-600/20 border border-blue-400/30 flex items-center justify-center text-blue-400">
                    <Camera className="h-7 w-7" />
                  </div>
                  <div className="space-y-1">
                    <div className="text-sm font-bold text-white">
                      Point Mobile Camera at Admit Pass QR
                    </div>
                    <p className="text-xs text-slate-300">
                      Automatically detects signed QR passes and checks in all squad members.
                    </p>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-2.5 justify-center">
                    <button
                      type="button"
                      onClick={handleStartCamera}
                      className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-3 text-sm font-bold text-white hover:bg-blue-500 transition shadow-md"
                    >
                      <Camera className="h-4 w-4" />
                      <span>Start Camera Scan</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-600 bg-slate-800 px-4 py-3 text-xs sm:text-sm font-bold text-slate-100 hover:bg-slate-700 transition"
                    >
                      <ImagePlus className="h-4 w-4 text-sky-400" />
                      <span>Photo / Screenshot</span>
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
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-800">
                {cameraError}
              </div>
            )}

            {typeof window !== "undefined" && !window.isSecureContext && (
              <div className="rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-xs text-blue-900">
                <strong>Mobile HTTP Note:</strong> iOS Safari &amp; Android Chrome require HTTPS for live video stream. Tap <strong>Photo / Screenshot</strong> above to snap &amp; verify passes with your phone camera, or run <code className="font-mono font-bold">npm run dev:mobile</code> on your PC for local HTTPS.
              </div>
            )}

            {/* Manual Admit Token Input */}
            <form onSubmit={handleManualSubmit} className="space-y-2 pt-2 border-t border-slate-100">
              <label className="text-xs sm:text-sm font-bold text-slate-700 block">
                Or Enter Admit Token / Paste QR Payload
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={scanInput}
                  onChange={(e) => setScanInput(e.target.value)}
                  placeholder="e.g. CF-TKT-6751 or FESTRA|TKT|..."
                  className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-blue-600 focus:outline-none"
                />
                <button
                  type="submit"
                  className="rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white hover:bg-slate-800 transition shrink-0"
                >
                  Check In Squad
                </button>
              </div>
            </form>
          </div>
        </div>

        {/* RIGHT COLUMN: Instant Scan Verification & Live Per-Member Name List Update */}
        <div className="lg:col-span-6 space-y-5">
          {outcome && (
            <div
              className={`rounded-3xl border p-5 space-y-2 shadow-sm ${
                outcome.status === "success"
                  ? "border-emerald-300 bg-emerald-50 text-emerald-950"
                  : outcome.status === "already_checked_in" || outcome.status === "payment_pending"
                  ? "border-amber-300 bg-amber-50 text-amber-950"
                  : "border-rose-300 bg-rose-50 text-rose-950"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-base sm:text-lg font-bold">
                  {outcome.status === "success" ? (
                    <CheckCircle2 className="h-6 w-6 text-emerald-600 shrink-0" />
                  ) : outcome.status === "already_checked_in" ||
                    outcome.status === "payment_pending" ? (
                    <AlertTriangle className="h-6 w-6 text-amber-600 shrink-0" />
                  ) : (
                    <ShieldAlert className="h-6 w-6 text-rose-600 shrink-0" />
                  )}
                  <span>
                    {outcome.status === "success"
                      ? `${outcome.checkpointName ? `${outcome.checkpointName} Verified` : "Present Marked"}: ${outcome.teamName}`
                      : outcome.status === "already_checked_in"
                      ? `Already Claimed${outcome.checkpointName ? ` (${outcome.checkpointName})` : ""}: ${outcome.teamName}`
                      : outcome.status === "payment_pending"
                      ? `Payment Pending: ${outcome.teamName}`
                      : "Invalid Admit Pass"}
                  </span>
                </div>

                {!cameraActive && (
                  <button
                    type="button"
                    onClick={handleStartCamera}
                    className="rounded-xl bg-blue-600 px-3.5 py-1.5 text-xs sm:text-sm font-bold text-white hover:bg-blue-700 transition"
                  >
                    Scan Next Pass →
                  </button>
                )}
              </div>
              <p className="text-xs sm:text-sm opacity-90">{outcome.message}</p>
            </div>
          )}

          {/* Live Per-Member Attendance Card for Scanned Team */}
          {inspectedTeam ? (
            <div className="rounded-3xl border border-blue-200 bg-white p-5 sm:p-6 shadow-sm space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
                <div>
                  <div className="text-xs font-bold uppercase tracking-wider text-blue-600">
                    {inspectedEvent?.title || "Registered Event"}
                  </div>
                  <h3 className="font-extrabold tracking-tight text-2xl text-blue-950 uppercase tracking-wide">
                    {inspectedTeam.teamName}
                  </h3>
                  <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 mt-1">
                    <span className="inline-flex items-center gap-1 font-bold text-slate-800 tabular-nums">
                      <Ticket className="h-3.5 w-3.5 text-blue-600" />
                      {inspectedTeam.ticketId}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Building2 className="h-3.5 w-3.5 text-slate-400" />
                      {inspectedTeam.collegeName}
                    </span>
                  </div>
                </div>

                <span className="rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 text-xs font-bold text-emerald-700">
                  {inspectedMembers.filter((m) => m.present).length} / {inspectedMembers.length} Present
                </span>
              </div>

              <div className="space-y-2">
                <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Team Members Updated in Name List (Tap to adjust individual attendance)
                </div>

                <div className="space-y-2.5">
                  {inspectedMembers.map((member) => {
                    const isLead = member.role === "lead";
                    const isPresent = Boolean(member.present);
                    return (
                      <div
                        key={member.id}
                        className={`rounded-2xl border p-3.5 flex items-center justify-between gap-3 transition ${
                          isPresent
                            ? "border-emerald-200 bg-emerald-50/50"
                            : "border-slate-200 bg-slate-50"
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div
                            className={`h-9 w-9 rounded-full flex items-center justify-center shrink-0 ${
                              isPresent
                                ? "bg-emerald-600 text-white"
                                : "bg-slate-200 text-slate-600"
                            }`}
                          >
                            {isLead ? <Crown className="h-4 w-4" /> : <User className="h-4 w-4" />}
                          </div>
                          <div className="min-w-0">
                            <div className="font-bold text-sm text-slate-900 truncate">
                              {member.name}
                            </div>
                            <div className="text-xs text-slate-500 truncate">
                              {isLead ? "Team Lead" : "Member"} • {member.email}
                            </div>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => toggleMemberPresence(inspectedTeam.id, member.id)}
                          className={`shrink-0 inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                            isPresent
                              ? "bg-emerald-600 text-white hover:bg-emerald-700 shadow-xs"
                              : "bg-white border border-slate-300 text-slate-700 hover:bg-slate-100"
                          }`}
                        >
                          <UserCheck className="h-3.5 w-3.5" />
                          <span>{isPresent ? "Present" : "Mark Present"}</span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : (
            <div className="rounded-3xl border border-blue-100 bg-white p-8 text-center space-y-3 shadow-sm">
              <div className="mx-auto h-12 w-12 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center">
                <UserCheck className="h-6 w-6" />
              </div>
              <h3 className="font-extrabold tracking-tight text-xl text-blue-950 uppercase tracking-wide">
                Ready for First Gate Scan
              </h3>
              <p className="text-xs sm:text-sm text-slate-600 max-w-sm mx-auto">
                Scan a student squad&apos;s Admit Pass QR on the left. All teammates will appear here and be marked <strong>Present</strong> in your event Name List immediately.
              </p>
            </div>
          )}

          {/* Recent Checked-In Squads Feed */}
          {recentCheckedTeams.length > 0 && (
            <div className="rounded-3xl border border-slate-200 bg-white p-5 space-y-3 shadow-sm">
              <div className="flex items-center justify-between">
                <h4 className="font-extrabold tracking-tight text-base text-blue-950 uppercase tracking-wide">
                  Recently Checked-In Squads
                </h4>
                <button
                  type="button"
                  onClick={() => {
                    const targetEvent = scopeEventId !== "all" ? scopeEventId : undefined;
                    if (targetEvent) setSelectedEventId(targetEvent);
                    setActiveSection("events");
                    pushAppUrl({
                      view: "dashboard",
                      section: "events",
                      eventId: targetEvent,
                    });
                  }}
                  className="text-xs font-bold text-blue-600 hover:underline"
                >
                  Full Name List →
                </button>
              </div>
              <div className="divide-y divide-slate-100">
                {recentCheckedTeams.map((tm) => {
                  const members = getNormalizedTeamMembers(tm);
                  const presentCount = members.filter((m) => m.present).length;
                  return (
                    <button
                      key={tm.id}
                      type="button"
                      onClick={() => setInspectedTeamId(tm.id)}
                      className="w-full py-2.5 flex items-center justify-between gap-2 text-left hover:bg-slate-50 px-2 rounded-xl transition"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-xs sm:text-sm text-slate-900 truncate">
                          {tm.teamName}
                        </div>
                        <div className="text-xs text-slate-500 tabular-nums">{tm.ticketId}</div>
                      </div>
                      <span className="shrink-0 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-xs font-bold text-emerald-700">
                        {presentCount}/{members.length} Present
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
