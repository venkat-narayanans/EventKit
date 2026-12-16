"use client";

import React, { useEffect, useRef, useState } from "react";
import { useStore, getOrganizerEvents } from "@/lib/store";
import {
  evaluateGateScan,
  GateScanResult,
} from "@/lib/qr";
import { decodeQrFromImageDataUrl, decodeQrFromVideoFrame } from "@/lib/qrScanner";
import {
  captureQrImageWithNativeCamera,
  ensureNativeCameraPermission,
  isNativeMobileApp,
  triggerScanHaptic,
} from "@/lib/mobileNative";
import {
  Camera,
  CheckCircle2,
  X,
  AlertTriangle,
  ShieldAlert,
  WifiOff,
  Wifi,
  ScanLine,
  Users,
} from "lucide-react";

interface GateScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  eventId?: string;
}

export const GateScannerModal: React.FC<GateScannerModalProps> = ({
  isOpen,
  onClose,
  eventId,
}) => {
  const { teams, checkInTeamMembers, events, selectedEventId, currentUser } = useStore();
  const myEvents = getOrganizerEvents(events, currentUser);
  const activeEventId = eventId || selectedEventId || myEvents[0]?.id;
  const activeEvent = myEvents.find((e) => e.id === activeEventId);
  const myEventIds = new Set(myEvents.map((e) => e.id));
  const scopedTeams = teams.filter((t) => myEventIds.has(t.eventId));

  const [scanInput, setScanInput] = useState("");
  const [outcome, setOutcome] = useState<GateScanResult | null>(null);
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== "undefined" ? navigator.onLine : true
  );
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  useEffect(() => {
    if (!isOpen) {
      stopCamera();
      setOutcome(null);
      setScanInput("");
      setCameraError(null);
    }
  }, [isOpen]);

  const stopCamera = () => {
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
  };

  const processTicketScan = (rawPayload: string) => {
    const result = evaluateGateScan(
      rawPayload,
      scopedTeams,
      activeEventId,
      activeEvent?.title
    );
    if (result.status === "success") {
      checkInTeamMembers(result.teamId);
      void triggerScanHaptic("success");
    } else if (result.status === "already_checked_in") {
      void triggerScanHaptic("warning");
    } else {
      void triggerScanHaptic("error");
    }
    setOutcome(result);
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!scanInput.trim()) return;
    processTicketScan(scanInput);
    setScanInput("");
  };

  const handleStartCamera = async () => {
    setCameraError(null);
    if (isNativeMobileApp()) {
      const granted = await ensureNativeCameraPermission();
      if (!granted) {
        setCameraError("Camera permission denied. Enable Camera access in device Settings.");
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
            processTicketScan(decoded);
            return;
          }
          setCameraError("No QR code found in captured photo. Try holding closer.");
          return;
        }
      }
      setCameraError(
        "Live camera stream requires HTTPS or localhost. Enter the Admit Token below."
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

      const scanLoop = () => {
        if (!streamRef.current || !videoRef.current || !canvasRef.current) return;
        const decoded = decodeQrFromVideoFrame(videoRef.current, canvasRef.current);
        if (decoded) {
          processTicketScan(decoded);
          stopCamera();
          return;
        }
        rafRef.current = requestAnimationFrame(scanLoop);
      };
      rafRef.current = requestAnimationFrame(scanLoop);
    } catch {
      setCameraError("Camera access denied or no camera available on this device.");
      stopCamera();
    }
  };

  if (!isOpen) return null;

  const eventTeams = scopedTeams.filter((t) => !activeEventId || t.eventId === activeEventId);
  const checkedInTotal = eventTeams.filter((t) => t.checkedIn).length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4">
      <div className="w-full max-w-lg rounded-3xl border border-slate-200 bg-white shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4 bg-slate-50/70">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-blue-600 text-white flex items-center justify-center">
              <ScanLine className="h-5 w-5" />
            </div>
            <div>
              <h3 className="font-extrabold tracking-tight text-xl text-blue-950 uppercase tracking-wide">
                Offline Gate QR Scanner
              </h3>
              <p className="text-[11px] text-slate-500 truncate max-w-[260px]">
                {activeEvent?.title || "All Tracks"} • {checkedInTotal}/{eventTeams.length} Checked In
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold border ${
                isOnline
                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                  : "bg-amber-50 text-amber-700 border-amber-200"
              }`}
            >
              {isOnline ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
              {isOnline ? "Online" : "Offline Mode"}
            </span>
            <button
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
              aria-label="Close Gate Scanner"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="p-6 space-y-5 text-xs">
          {/* Camera Preview / Trigger */}
          <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-4 text-center space-y-3">
            <video
              ref={videoRef}
              className={`w-full max-h-52 rounded-xl bg-black object-cover ${cameraActive ? "block" : "hidden"}`}
              muted
              playsInline
              autoPlay
            />
            <canvas ref={canvasRef} className="hidden" />
            {cameraActive ? (
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={stopCamera}
                  className="rounded-xl bg-rose-600 px-4 py-1.5 text-xs font-bold text-white"
                >
                  Stop Camera
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={handleStartCamera}
                  className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 font-bold text-white hover:bg-blue-700 transition shadow-sm"
                >
                  <Camera className="h-4 w-4" />
                  <span>Activate Camera QR Scanner</span>
                </button>
                <p className="text-[11px] text-slate-500">
                  Verifies signed <code className="font-mono">FESTRA|TKT|...</code> QR tokens instantaneously without internet.
                </p>
                {cameraError && (
                  <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-1.5">
                    {cameraError}
                  </p>
                )}
              </div>
            )}
          </div>

          {/* USB Scanner / Manual Ticket Token Input */}
          <form onSubmit={handleManualSubmit} className="space-y-2">
            <label className="font-bold text-slate-700 block">
              Scan Payload or Ticket Token
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={scanInput}
                onChange={(e) => setScanInput(e.target.value)}
                placeholder="Paste FESTRA|TKT|... or type CF-TKT-..."
                className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 font-mono text-xs text-slate-900 focus:bg-white focus:border-blue-600 focus:outline-none"
              />
              <button
                type="submit"
                className="rounded-xl bg-slate-900 px-4 py-2 font-bold text-white hover:bg-slate-800 transition"
              >
                Verify &amp; Check In
              </button>
            </div>
          </form>

          {/* Scan Result Banner */}
          {outcome && (
            <div
              className={`rounded-2xl border p-4 space-y-1.5 ${
                outcome.status === "success"
                  ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                  : outcome.status === "already_checked_in" || outcome.status === "payment_pending"
                  ? "border-amber-200 bg-amber-50 text-amber-900"
                  : "border-rose-200 bg-rose-50 text-rose-900"
              }`}
            >
              <div className="flex items-center gap-2 font-bold text-sm">
                {outcome.status === "success" ? (
                  <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                ) : outcome.status === "already_checked_in" ||
                  outcome.status === "payment_pending" ? (
                  <AlertTriangle className="h-5 w-5 text-amber-600" />
                ) : (
                  <ShieldAlert className="h-5 w-5 text-rose-600" />
                )}
                <span>
                  {outcome.status === "success"
                    ? `CHECK-IN APPROVED: ${outcome.teamName}`
                    : outcome.status === "already_checked_in"
                    ? `ALREADY CHECKED IN: ${outcome.teamName}`
                    : outcome.status === "payment_pending"
                    ? `PAYMENT PENDING: ${outcome.teamName}`
                    : "VERIFICATION FAILED"}
                </span>
              </div>
              <p className="text-xs opacity-90">{outcome.message}</p>
              {outcome.status === "success" && (
                <div className="flex items-center gap-3 text-[11px] font-semibold pt-1">
                  <span className="font-mono">{outcome.ticketId}</span>
                  <span>•</span>
                  <span className="inline-flex items-center gap-1">
                    <Users className="h-3.5 w-3.5" />
                    {outcome.memberCount} member(s)
                  </span>
                  <span>•</span>
                  <span>{outcome.collegeName}</span>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
