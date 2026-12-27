"use client";

import React, { useState, useEffect, useMemo } from "react";
import QRCode from "qrcode";
import { saveOrShareGeneratedFile } from "@/lib/mobileNative";
import {
  useStore,
  getOrganizerEvents,
  fetchOrganizerWorkspaceFromServer,
  pushWorkspaceToServer,
} from "@/lib/store";
import {
  QrCode,
  X,
  Copy,
  Check,
  Download,
  ExternalLink,
  Printer,
  Sparkles,
  MapPin,
  Calendar,
  Trophy,
  CreditCard,
  Smartphone,
} from "lucide-react";

interface EventRegistrationQrModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialEventId?: string | null;
}

export const EventRegistrationQrModal: React.FC<EventRegistrationQrModalProps> = ({
  isOpen,
  onClose,
  initialEventId = null,
}) => {
  const { events: allEvents, currentUser } = useStore();
  const events = useMemo(
    () => getOrganizerEvents(allEvents, currentUser),
    [allEvents, currentUser]
  );

  // Set by the server. It is what limits students to this organisation's events.
  const orgId = events.find((e) => e.orgId)?.orgId;
  const orgName = currentUser?.institution || "your organisation";

  // "all" = every event of this organisation; otherwise specific event ID
  const [selectedTarget, setSelectedTarget] = useState<string>("all");
  const [modalTab, setModalTab] = useState<"qr" | "poster">("qr");
  const [qrDataUrl, setQrDataUrl] = useState<string>("");
  const [qrSvg, setQrSvg] = useState<string>("");
  const [isCopied, setIsCopied] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [lanIp, setLanIp] = useState<string | null>(null);
  const [useLanOrigin, setUseLanOrigin] = useState(true);

  useEffect(() => {
    if (!isOpen || typeof window === "undefined") return;
    const host = window.location.hostname;
    if (host !== "localhost" && host !== "127.0.0.1") return;

    fetch("/api/network")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { primaryIp?: string | null } | null) => {
        if (data?.primaryIp) {
          setLanIp(data.primaryIp);
        }
      })
      .catch(() => {
        // Ignore network helper lookup errors
      });
  }, [isOpen]);

  // Sync initial event id only when modal opens or initialEventId changes
  useEffect(() => {
    if (!isOpen) return;
    void pushWorkspaceToServer().then(() => fetchOrganizerWorkspaceFromServer(currentUser?.id));
    const storeState = useStore.getState();
    const owned = getOrganizerEvents(storeState.events, storeState.currentUser);
    if (initialEventId && owned.some((e) => e.id === initialEventId)) {
      setSelectedTarget(initialEventId);
    } else {
      setSelectedTarget("all");
    }
    setModalTab("qr");
    setIsCopied(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialEventId]);

  const selectedEvent =
    selectedTarget !== "all"
      ? events.find((e) => e.id === selectedTarget) || null
      : null;

  // Build target URL (auto-swaps localhost -> Wi-Fi LAN IP so phones on same Wi-Fi can scan & open!)
  const origin = (() => {
    if (typeof window === "undefined" || !window.location?.origin || window.location.origin === "null") {
      return "http://localhost:3000";
    }
    const { protocol, hostname, port, origin: winOrigin } = window.location;
    if ((hostname === "localhost" || hostname === "127.0.0.1") && lanIp && useLanOrigin) {
      return `${protocol}//${lanIp}${port ? `:${port}` : ""}`;
    }
    return winOrigin;
  })();

  const isLocalHost =
    typeof window !== "undefined" &&
    (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1");

  const targetUrl =
    selectedTarget === "all"
      ? orgId
        ? `${origin}/?view=portal&org=${orgId}`
        : ""
      : `${origin}/?view=portal&event=${selectedTarget}`;

  // Generate QR code whenever targetUrl changes
  useEffect(() => {
    let isCancelled = false;
    if (!targetUrl) {
      setQrDataUrl("");
      setQrSvg("");
      return;
    }
    setIsGenerating(true);

    const generateCodes = async () => {
      try {
        const [dataUrl, svg] = await Promise.all([
          QRCode.toDataURL(targetUrl, {
            width: 800,
            margin: 2,
            color: {
              dark: "#0f172a", // Deep slate
              light: "#ffffff",
            },
            errorCorrectionLevel: "H",
          }),
          QRCode.toString(targetUrl, {
            type: "svg",
            margin: 2,
            color: {
              dark: "#0f172a",
              light: "#ffffff",
            },
            errorCorrectionLevel: "H",
          }),
        ]);

        if (!isCancelled) {
          setQrDataUrl(dataUrl);
          setQrSvg(svg);
          setIsGenerating(false);
        }
      } catch (err) {
        console.error("Failed to generate QR code", err);
        if (!isCancelled) {
          setIsGenerating(false);
        }
      }
    };

    generateCodes();

    return () => {
      isCancelled = true;
    };
  }, [targetUrl]);

  // Copy link handler
  const handleCopyLink = async () => {
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(targetUrl);
      } else {
        const el = document.createElement("textarea");
        el.value = targetUrl;
        document.body.appendChild(el);
        el.select();
        document.execCommand("copy");
        document.body.removeChild(el);
      }
      setIsCopied(true);
      setTimeout(() => setIsCopied(false), 2500);
    } catch (err) {
      console.error("Failed to copy link", err);
    }
  };

  // Download / Native Share PNG handler
  const handleDownloadPng = () => {
    if (!qrDataUrl) return;
    const filename =
      selectedTarget === "all"
        ? "feztra-all-events-registration-qr.png"
        : `feztra-qr-${selectedEvent?.id || "event"}.png`;
    void saveOrShareGeneratedFile({
      filename,
      dataUrl: qrDataUrl,
      mimeType: "image/png",
      shareTitle: "Feztra Event Registration QR",
    });
  };

  // Download / Native Share SVG handler
  const handleDownloadSvg = () => {
    if (!qrSvg) return;
    const filename =
      selectedTarget === "all"
        ? "feztra-all-events-registration-qr.svg"
        : `feztra-qr-${selectedEvent?.id || "event"}.svg`;
    void saveOrShareGeneratedFile({
      filename,
      textContent: qrSvg,
      mimeType: "image/svg+xml",
      shareTitle: "Feztra Event Registration QR (SVG)",
    });
  };

  // Direct print handler for A4 poster
  const handlePrintPoster = () => {
    window.print();
  };

  const formatDate = (iso?: string) => {
    if (!iso) return "";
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

  if (!isOpen) return null;

  return (
    <div className="ws-scrim fixed inset-0 !mt-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 overflow-y-auto">
      {/* Click outside backdrop */}
      <div className="fixed inset-0" onClick={onClose} />

      {/* Main Modal Card */}
      <div className="ws-window relative w-full max-w-3xl rounded-3xl border border-slate-200 bg-white p-5 sm:p-7 shadow-2xl z-10 space-y-5 my-4 sm:my-8 max-h-[92dvh] overflow-y-auto no-scrollbar">
        {/* Header Bar */}
        <div className="flex items-start justify-between border-b border-slate-200 pb-4">
          <div className="space-y-1">
            <h2 className="font-semibold tracking-tight text-2xl sm:text-3xl text-slate-900">
              Registration QR code
            </h2>
            <p className="text-sm text-slate-600">
              Students scan it to read about the event and register.
            </p>
          </div>

          <button
            onClick={onClose}
            aria-label="Close"
            className="rounded-xl border border-slate-200 p-2 text-slate-500 hover:text-slate-700 hover:bg-slate-50 transition"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Target Scope Selection & Tab Controls */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50 p-3 rounded-2xl border border-slate-200">
          <div className="flex-1 space-y-1">
            <label className="text-xs font-semibold text-slate-600 flex items-center gap-1.5">
              <span>Opens</span>
            </label>
            <select
              value={selectedTarget}
              onChange={(e) => setSelectedTarget(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900 hover:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 cursor-pointer"
            >
              <option value="all">All events by {orgName}</option>
              {events.map((ev) => (
                <option key={ev.id} value={ev.id}>
                   {ev.title || "Untitled event"} ({(ev.category || "event").replace(/_/g, " ")})
                </option>
              ))}
            </select>
          </div>

          {/* View Tab Toggle: QR Digital vs Printable A4 Poster */}
          <div className="flex items-center rounded-xl border border-slate-200 bg-white p-1 text-xs self-stretch sm:self-end">
            <button
              onClick={() => setModalTab("qr")}
              className={`flex-1 sm:flex-initial flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold transition ${
                modalTab === "qr"
                  ? "bg-slate-900 text-white"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <QrCode className="h-3.5 w-3.5" />
              <span>QR and link</span>
            </button>
            <button
              onClick={() => setModalTab("poster")}
              className={`flex-1 sm:flex-initial flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold transition ${
                modalTab === "poster"
                  ? "bg-slate-900 text-white"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Printer className="h-3.5 w-3.5" />
              <span>A4 poster</span>
            </button>
          </div>
        </div>

        {/* TAB 1: DIGITAL QR & LINK HUB */}
        {isLocalHost && lanIp && (
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
            <div className="text-emerald-950">
              <strong className="block sm:inline">Testing on your Wi-Fi:</strong>{" "}
              <span className="text-emerald-800">
                {useLanOrigin
                  ? `QR points to ${origin} so phones on the same Wi-Fi can open it.`
                  : "QR points to localhost (desktop only)."}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setUseLanOrigin(!useLanOrigin)}
              className="shrink-0 rounded-xl border border-emerald-300 bg-white px-3 py-1.5 font-semibold text-emerald-700 hover:bg-emerald-100 transition"
            >
              {useLanOrigin ? `Using ${lanIp}` : "Use my network address"}
            </button>
          </div>
        )}

        {modalTab === "qr" && (
          <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
            {/* Left Column: Big Scannable QR Code */}
            <div className="md:col-span-5 flex flex-col items-center justify-center space-y-3 p-5 rounded-2xl border border-slate-200 bg-blue-50/40 text-center">
              <div className="relative rounded-2xl bg-white p-3.5 border border-slate-200/80 group">
                {isGenerating ? (
                  <div className="h-52 w-52 sm:h-56 sm:w-56 flex items-center justify-center text-sm text-slate-600">
                    Making the QR code
                  </div>
                ) : qrDataUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={qrDataUrl}
                    alt="Registration QR Code"
                    className="h-52 w-52 sm:h-56 sm:w-56 object-contain rounded-lg"
                  />
                ) : (
                  <div className="flex h-52 w-52 items-center justify-center text-sm text-slate-600 sm:h-56 sm:w-56">
                    Go online once to make this code.
                  </div>
                )}

                {/* Center Badge Accent */}
                <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                  <div className="h-10 w-10 rounded-xl bg-white shadow-lg border border-blue-200 flex items-center justify-center">
                    <div className="h-6 w-6 rounded-lg bg-blue-600 flex items-center justify-center text-white font-semibold tracking-tight text-sm">
                      F
                    </div>
                  </div>
                </div>
              </div>

              <div className="space-y-0.5">
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 bg-blue-100/70 px-2.5 py-0.5 rounded-md border border-blue-200">
                  <Smartphone className="h-3 w-3" />
                  <span>Scan to register</span>
                </span>
                <p className="text-sm text-slate-600 pt-1">
                  Works with any phone camera.
                </p>
              </div>
            </div>

            {/* Right Column: Destination Info, Live URL & Export Buttons */}
            <div className="md:col-span-7 space-y-4">
              {/* Destination Card Summary */}
              <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2 ">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-500">
                    Opens
                  </span>
                  <span className="rounded-md px-2 py-0.5 text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                    Open
                  </span>
                </div>

                <div className="font-semibold tracking-tight text-lg sm:text-xl text-slate-900 leading-snug">
                  {selectedTarget === "all"
                    ? `All events by ${orgName}`
                    : selectedEvent?.title}
                </div>

                {selectedEvent ? (
                  <div className="grid grid-cols-2 gap-2 text-xs text-slate-600 border-t border-slate-100 pt-2 font-medium">
                    <div className="flex items-center gap-1.5 truncate">
                      <MapPin className="h-3.5 w-3.5 text-slate-500 flex-shrink-0" />
                      <span className="truncate">{selectedEvent.venue || "To be announced"}</span>
                    </div>
                    <div className="flex items-center gap-1.5 truncate">
                      <Calendar className="h-3.5 w-3.5 text-slate-500 flex-shrink-0" />
                      <span className="truncate">{formatDate(selectedEvent.startDate)}</span>
                    </div>
                    {selectedEvent.prizes?.pool && (
                      <div className="flex items-center gap-1.5 truncate">
                        <Trophy className="h-3.5 w-3.5 text-slate-500 flex-shrink-0" />
                        <span className="truncate">Prize: {selectedEvent.prizes.pool}</span>
                      </div>
                    )}
                    <div className="flex items-center gap-1.5 truncate">
                      <CreditCard className="h-3.5 w-3.5 text-slate-500 flex-shrink-0" />
                      <span className="truncate">
                        {selectedEvent.isPaid ? `₹${selectedEvent.ticketPrice || 0} per squad` : "Free entry"}
                      </span>
                    </div>
                  </div>
                ) : (
                  <p className="text-sm text-slate-600 leading-relaxed">
                    Students see your {events.length} {events.length === 1 ? "event" : "events"} and pick one. They do not see events by other organisations.
                  </p>
                )}
              </div>

              {/* URL Display with 1-Click Copy */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-600">
                  Registration link
                </label>
                <div className="flex items-center gap-2">
                  <div className="flex-1 truncate rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700 select-all">
                    {targetUrl || "Go online once to make this link"}
                  </div>
                  <button
                    onClick={handleCopyLink}
                    disabled={!targetUrl}
                    className={`flex items-center gap-1 rounded-xl px-3.5 py-2 text-xs font-semibold transition min-h-[36px] ${
                      isCopied
                        ? "bg-emerald-600 text-white"
                        : "bg-slate-900 text-white hover:bg-slate-700"
                    }`}
                  >
                    {isCopied ? (
                      <>
                        <Check className="h-3.5 w-3.5" />
                        <span>Copied</span>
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

              {/* Action Buttons Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                <button
                  onClick={handleDownloadPng}
                  disabled={!qrDataUrl}
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50/70 px-3 py-2 text-xs font-semibold text-blue-700 hover:bg-blue-100 transition min-h-[38px]"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Download PNG</span>
                </button>

                <button
                  onClick={handleDownloadSvg}
                  disabled={!qrSvg}
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:text-blue-600 hover:border-blue-300 transition min-h-[38px]"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Download SVG</span>
                </button>

                <a
                  href={targetUrl || undefined}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:text-blue-600 hover:border-blue-300 transition min-h-[38px]"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>Open link</span>
                </a>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: PRINTABLE A4 STANDEE / NOTICE BOARD POSTER PREVIEW */}
        {modalTab === "poster" && (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-3">
              <div>
                <h3 className="font-semibold tracking-tight text-lg text-slate-900">
                  A4 poster and desk standee
                </h3>
                <p className="text-sm text-slate-600">
                  Print it for notice boards and the registration desk.
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={handlePrintPoster}
                  className="flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-slate-700 transition min-h-[36px]"
                >
                  <Printer className="h-4 w-4" />
                  <span>Print or save PDF</span>
                </button>
                <button
                  onClick={handleDownloadPng}
                  className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:text-blue-600 transition min-h-[36px]"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Download QR</span>
                </button>
              </div>
            </div>

            {/* Poster Canvas Preview */}
            <div className="flex justify-center p-2 sm:p-4 bg-slate-100/70 rounded-2xl overflow-x-auto">
              <div
                id="festra-printable-poster"
                className="w-full max-w-lg bg-white rounded-3xl border-2 border-blue-600 p-6 sm:p-8 space-y-6 shadow-xl relative overflow-hidden text-center"
              >
                {/* Decorative Top Bar */}
                <div className="absolute top-0 left-0 right-0 h-2 bg-amber-400" />

                {/* Fest Brand Header */}
                <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                  <div className="flex items-center gap-2">
                    <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-600 text-white font-semibold tracking-tight text-xl ">
                      F
                    </div>
                    <div className="text-left">
                      <div className="font-semibold tracking-tight text-xl text-slate-900 leading-none">
                        FEZTRA 2026
                      </div>
                      <div className="text-xs font-semibold text-blue-600">
                        Campus events
                      </div>
                    </div>
                  </div>

                  <span className="rounded-md px-3 py-1 text-xs font-semibold bg-blue-50 text-blue-700 border border-blue-200">
                    Register here
                  </span>
                </div>

                {/* Event Title Banner */}
                <div className="space-y-1.5 pt-1">
                  <span className="inline-block rounded-md px-2.5 py-0.5 text-xs font-semibold bg-slate-100 text-slate-700">
                    {selectedEvent ? (selectedEvent.category || "event").replace(/_/g, " ") : orgName}
                  </span>
                  <h2 className="font-semibold tracking-tight text-2xl sm:text-3xl text-slate-900 leading-tight">
                    {selectedEvent ? selectedEvent.title : "Events and registration"}
                  </h2>
                  <p className="text-xs text-slate-600 max-w-md mx-auto leading-relaxed">
                    {selectedEvent
                      ? selectedEvent.tagline
                      : "Scan with your phone camera to see the events and register your squad."}
                  </p>
                </div>

                {/* High Impact QR Display */}
                <div className="flex flex-col items-center justify-center space-y-2 py-1">
                  <div className="rounded-2xl border-2 border-dashed border-blue-400 bg-white p-3 ">
                    {qrDataUrl && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={qrDataUrl}
                        alt={`Printable QR poster code for ${selectedEvent ? selectedEvent.title : "campus event registration"}`}
                        loading="lazy"
                        className="h-48 w-48 sm:h-56 sm:w-56 object-contain"
                      />
                    )}
                  </div>
                  <div className="text-xs font-semibold text-blue-600">
                    Scan with your phone camera
                  </div>
                  <div className="text-sm text-slate-600 break-all max-w-sm">
                    {targetUrl}
                  </div>
                </div>

                {/* Key Event Details Grid */}
                {selectedEvent ? (
                  <div className="grid grid-cols-2 gap-3 text-left border-t border-b border-slate-100 py-4 text-xs">
                    <div className="space-y-0.5">
                      <div className="text-xs font-semibold text-slate-500">Venue</div>
                      <div className="font-semibold text-slate-800 truncate">{selectedEvent.venue || "To be announced"}</div>
                    </div>
                    <div className="space-y-0.5">
                      <div className="text-xs font-semibold text-slate-500">Date</div>
                      <div className="font-semibold text-slate-800 truncate">{formatDate(selectedEvent.startDate)}</div>
                    </div>
                    {selectedEvent.prizes?.pool && (
                      <div className="space-y-0.5">
                        <div className="text-xs font-semibold text-slate-500">Prizes</div>
                        <div className="font-semibold text-blue-600 text-sm">{selectedEvent.prizes.pool}</div>
                      </div>
                    )}
                    <div className="space-y-0.5">
                      <div className="text-xs font-semibold text-slate-500">Entry fee</div>
                      <div className="font-semibold text-emerald-600 tabular-nums">
                        {selectedEvent.isPaid ? `₹${selectedEvent.ticketPrice} per squad` : "Free"}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="border-t border-b border-slate-100 py-3 text-xs text-slate-600">
                    <div className="font-semibold text-slate-900">
                      {events.length} events open for registration
                    </div>
                  </div>
                )}

                {/* Poster Footer */}
                <div className="pt-1 flex items-center justify-between text-sm text-slate-600">
                  <span>Feztra</span>
                  <span>feztra</span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Modal Footer */}
        <div className="flex items-center justify-between border-t border-slate-100 pt-3 text-sm text-slate-600">
          <div className="flex items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5 text-slate-500" />
            <span>The code still scans from a small print.</span>
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-2 font-semibold text-slate-700 hover:bg-slate-100 transition"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
