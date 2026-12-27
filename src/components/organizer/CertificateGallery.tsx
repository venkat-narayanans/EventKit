"use client";

import React, { useEffect, useMemo, useState } from "react";
import { CertificateBatchType, GeneratedCertificate, RegisteredTeam } from "@/types";
import { SITE_URL } from "@/lib/seo";
import { csvFile } from "@/lib/csv";
import { useStore } from "@/lib/store";
import { CertificateCanvasRenderer } from "./CertificateCanvasRenderer";
import { buildCertificateVerifyUrl } from "@/lib/qr";
import { saveOrShareGeneratedFile } from "@/lib/mobileNative";
import {
  buildMailtoLink,
  buildTeamLeadCertificateBatches,
  buildTeamLeadMailtoLink,
  generateLinkedInCertificateUrl,
  renderCertificateToPngDataUrl,
  renderCertificateToSvg,
  withDisplayFont,
} from "@/lib/certificate";
import {
  ArrowLeft,
  Award,
  Ban,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileCode2,
  FileImage,
  FileSpreadsheet,
  Grid2x2,
  Grid3x3,
  Lock,
  Mail,
  Printer,
  RotateCcw,
  Search,
  Send,
  Sparkles,
  Trophy,
  Users,
  X,
} from "lucide-react";
import { cancelPdfJob, startPdfJob, usePdfJob } from "@/lib/pdfJob";

interface CertificateGalleryProps {
  participationCerts: GeneratedCertificate[];
  winnerCerts: GeneratedCertificate[];
  teams?: RegisteredTeam[];
  activeTab: CertificateBatchType;
  onChangeTab: (tab: CertificateBatchType) => void;
  isLeaderboardFinalized: boolean;
  onBackToEditor: () => void;
  onRegenerateParticipation: () => void;
  onGenerateWinners: () => void;
  onGoToLeaderboard: () => void;
  onMarkEmailsSent: (certIds: string[]) => void;
  onMakeHelpers: () => void;
}

const HELPER_TABS = [
  ["judge", "Judges"],
  ["mentor", "Mentors"],
  ["volunteer", "Volunteers"],
] as const;

export const CertificateGallery: React.FC<CertificateGalleryProps> = ({
  participationCerts,
  winnerCerts,
  teams = [],
  activeTab,
  onChangeTab,
  isLeaderboardFinalized,
  onBackToEditor,
  onRegenerateParticipation,
  onGenerateWinners,
  onGoToLeaderboard,
  onMarkEmailsSent,
  onMakeHelpers,
}) => {
  const pdfJob = usePdfJob();
  const { revokeCertificate, reinstateCertificate, currentUser } = useStore();
  const [searchQuery, setSearchQuery] = useState("");
  const [columns, setColumns] = useState<2 | 3>(3);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  // Bulk Email Dispatch Modal state
  const [isEmailModalOpen, setIsEmailModalOpen] = useState(false);
  const [emailDispatchMode, setEmailDispatchMode] = useState<"team_leads" | "individual">("team_leads");
  const [isSendingEmails, setIsSendingEmails] = useState(false);
  const [sendProgress, setSendProgress] = useState(0);
  const [emailSubject, setEmailSubject] = useState("");
  const [emailToast, setEmailToast] = useState<string | null>(null);

  const isHelperTab = activeTab !== "winner" && activeTab !== "participation";
  const activeList = useMemo(
    () => (activeTab === "winner" ? winnerCerts : participationCerts.filter((c) => c.batchType === activeTab)),
    [activeTab, winnerCerts, participationCerts]
  );
  const countOf = (type: CertificateBatchType) => participationCerts.filter((c) => c.batchType === type).length;
  const teamLeadBatches = useMemo(
    () => buildTeamLeadCertificateBatches(activeList, teams),
    [activeList, teams]
  );

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return activeList.filter((cert) => {
      if (!q) return true;
      return (
        cert.recipient.name.toLowerCase().includes(q) ||
        cert.recipient.email.toLowerCase().includes(q) ||
        cert.recipient.teamName.toLowerCase().includes(q) ||
        cert.recipient.collegeName.toLowerCase().includes(q) ||
        (cert.recipient.projectTitle || "").toLowerCase().includes(q) ||
        (cert.recipient.leaderboardPlace || "").toLowerCase().includes(q) ||
        cert.recipient.certificateCode.toLowerCase().includes(q)
      );
    });
  }, [activeList, searchQuery]);

  const sentCount = useMemo(
    () => activeList.filter((c) => Boolean(c.emailSentAt)).length,
    [activeList]
  );

  const activeLightboxCert =
    lightboxIndex !== null ? filtered[lightboxIndex] || null : null;

  const showToast = (msg: string) => {
    setEmailToast(msg);
    setTimeout(() => setEmailToast(null), 3200);
  };

  // Keyboard navigation inside Lightbox
  useEffect(() => {
    if (lightboxIndex === null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setLightboxIndex(null);
      if (e.key === "ArrowRight") {
        setLightboxIndex((prev) =>
          prev === null ? null : Math.min(filtered.length - 1, prev + 1)
        );
      }
      if (e.key === "ArrowLeft") {
        setLightboxIndex((prev) => (prev === null ? null : Math.max(0, prev - 1)));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [lightboxIndex, filtered.length]);

  const openBulkEmailModal = () => {
    const sampleTitle = activeList[0]?.eventTitle || "Campus Event";
    setEmailSubject(
      activeTab === "winner"
        ? `Your winner certificate for ${sampleTitle}`
        : `Your certificate for ${sampleTitle}`
    );
    setSendProgress(0);
    setIsEmailModalOpen(true);
  };

  /** Sends the request and marks only what the email service really accepted. */
  const dispatch = async (payload: Record<string, unknown>) => {
    setIsSendingEmails(true);
    setSendProgress(25);
    try {
      const response = await fetch("/api/certificates/dispatch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const result = (await response.json()) as {
        ok?: boolean;
        mode?: string;
        error?: string;
        readyCount?: number;
        failedCount?: number;
        sentIds?: string[];
      };
      const sentIds = result.sentIds || [];
      if (sentIds.length > 0) onMarkEmailsSent(sentIds);
      if (!response.ok || !result.ok) {
        showToast(result.error || "The certificates were not sent. Please try again.");
      } else if (result.mode === "not-configured") {
        showToast(
          `Nothing was sent: email is not set up yet. ${
            result.readyCount ?? 0
          } certificate(s) are ready. Use the Mail app button until then.`
        );
      } else {
        setSendProgress(100);
        showToast(
          `Sent ${sentIds.length} certificate(s) by email.${
            result.failedCount ? ` ${result.failedCount} could not be sent.` : ""
          }`
        );
      }
    } catch {
      showToast("The server cannot be reached. No certificates were sent.");
    } finally {
      setIsSendingEmails(false);
    }
  };

  const handleSendAllToTeamLeads = async () => {
    if (teamLeadBatches.length === 0) return;
    const validBatches = teamLeadBatches.filter((b) => b.leaderEmail.includes("@"));
    if (validBatches.length === 0) {
      showToast("No valid Team Lead emails found for generated certificates.");
      return;
    }

    const origin =
      typeof window !== "undefined" ? window.location.origin : SITE_URL;

    await dispatch({
      dispatchMode: "team_leads",
      origin,
      teamBatches: validBatches.map((batch) => ({
        teamName: batch.teamName,
        leaderName: batch.leaderName,
        leaderEmail: batch.leaderEmail,
        eventTitle: batch.eventTitle,
        batchType: batch.batchType,
        certificates: batch.memberCerts.map((c) => ({
          id: c.id,
          recipientName: c.recipient.name,
          certificateCode: c.recipient.certificateCode,
          awardRole: c.recipient.awardRole,
          leaderboardPlace: c.recipient.leaderboardPlace,
          projectTitle: c.recipient.projectTitle,
        })),
      })),
    });
  };

  const handleBulkEmailSend = async () => {
    if (emailDispatchMode === "team_leads") {
      await handleSendAllToTeamLeads();
      return;
    }
    await sendCertificates(activeList, emailSubject);
  };

  const sendCertificates = async (certs: GeneratedCertificate[], subject?: string) => {
    const withEmail = certs.filter((c) => c.recipient.email.includes("@"));
    if (withEmail.length === 0) {
      showToast("No email address is saved for this certificate.");
      return;
    }
    await dispatch({
      subject,
      origin: window.location.origin,
      certificates: withEmail.map((c) => ({
        id: c.id,
        recipientEmail: c.recipient.email,
        recipientName: c.recipient.name,
        eventTitle: c.eventTitle,
        certificateCode: c.recipient.certificateCode,
        awardRole: c.recipient.awardRole,
        batchType: c.batchType,
        leaderboardPlace: c.recipient.leaderboardPlace,
        projectTitle: c.recipient.projectTitle,
      })),
    });
  };

  const handleSingleEmailDispatch = (cert: GeneratedCertificate) => sendCertificates([cert]);

  const handleCopyAllEmails = () => {
    const list = Array.from(new Set(activeList.map((c) => c.recipient.email).filter((e) => e.includes("@"))));
    const emails = list.join(", ");
    navigator.clipboard?.writeText(emails);
    showToast(`Copied ${list.length} email address${list.length === 1 ? "" : "es"}.`);
  };

  const handleDownloadDispatchCsv = () => {
    const headers = [
      "Certificate ID",
      "Batch Type",
      "Student Name",
      "Registered Email",
      "Team Name",
      "College",
      "Leaderboard Place",
      "Project Title",
      "Verification URL",
      "Email Status",
    ];
    const rows = activeList.map((c) => [
      c.recipient.certificateCode,
      c.batchType,
      c.recipient.name,
      c.recipient.email,
      c.recipient.teamName,
      c.recipient.collegeName,
      c.recipient.leaderboardPlace || c.recipient.awardRole,
      c.recipient.projectTitle || "",
      buildCertificateVerifyUrl(c.recipient.certificateCode),
      c.emailSentAt ? "Sent" : "Pending",
    ]);
    const csv = csvFile([headers, ...rows]);
    void saveOrShareGeneratedFile({
      filename: `Feztra_${activeTab}_email_dispatch_${activeList.length}.csv`,
      textContent: csv,
      mimeType: "text/csv;charset=utf-8;",
      shareTitle: "Feztra Certificate Dispatch CSV",
    });
  };

  const handleDownloadSvg = async (cert: GeneratedCertificate) => {
    const svg = await withDisplayFont(
      renderCertificateToSvg(cert.templateSnapshot, cert.recipient, cert.eventTitle)
    );
    const safeName = cert.recipient.name.replace(/[^a-zA-Z0-9]+/g, "_");
    void saveOrShareGeneratedFile({
      filename: `${cert.recipient.certificateCode}_${safeName}.svg`,
      textContent: svg,
      mimeType: "image/svg+xml;charset=utf-8",
      shareTitle: `${cert.recipient.name} — Certificate SVG`,
    });
  };

  const handleDownloadPng = async (cert: GeneratedCertificate) => {
    try {
      setDownloadingId(cert.id);
      const dataUrl = await renderCertificateToPngDataUrl(
        cert.templateSnapshot,
        cert.recipient,
        cert.eventTitle,
        2
      );
      const safeName = cert.recipient.name.replace(/[^a-zA-Z0-9]+/g, "_");
      await saveOrShareGeneratedFile({
        filename: `${cert.recipient.certificateCode}_${safeName}.png`,
        dataUrl,
        mimeType: "image/png",
        shareTitle: `${cert.recipient.name} — Certificate PNG`,
      });
    } catch {
      await handleDownloadSvg(cert);
    } finally {
      setDownloadingId(null);
    }
  };

  const handlePrintAllBooklet = (targetCerts: GeneratedCertificate[]) => {
    const printWin = window.open("", "_blank", "width=1200,height=850");
    if (!printWin) {
      window.print();
      return;
    }

    const pagesHtml = targetCerts
      .map((cert) => {
        const svg = renderCertificateToSvg(
          cert.templateSnapshot,
          cert.recipient,
          cert.eventTitle
        );
        return `<div class="cert-page">${svg}</div>`;
      })
      .join("\n");

    printWin.document.write(`<!DOCTYPE html>
<html>
<head>
  <title>Feztra ${activeTab === "winner" ? "Winner" : "Participation"} Certificates (${targetCerts.length})</title>
  <style>
    @font-face { font-family: "Festra Certificate"; src: url("${window.location.origin}/fonts/lilita-one.woff2") format("woff2"); font-weight: 100 900; }
    @page { size: A4 landscape; margin: 0; }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { background: #e2e8f0; font-family: Inter, sans-serif; }
    .toolbar { position: sticky; top: 0; z-index: 10; background: #0f172a; color: #fff; padding: 12px 20px; display: flex; justify-content: space-between; align-items: center; }
    .toolbar button { background: #2563eb; color: #fff; border: none; padding: 8px 18px; border-radius: 8px; font-weight: 700; cursor: pointer; }
    .cert-page { width: 100%; max-width: 1120px; margin: 20px auto; background: #fff; box-shadow: 0 10px 30px rgba(0,0,0,0.12); page-break-after: always; break-after: page; }
    .cert-page svg { width: 100%; height: auto; display: block; }
    @media print {
      body { background: #fff; }
      .toolbar { display: none; }
      .cert-page { margin: 0; max-width: none; width: 100vw; height: 100vh; box-shadow: none; display: flex; align-items: center; justify-content: center; }
      .cert-page svg { width: 100%; height: 100%; }
    }
  </style>
</head>
<body>
  <div class="toolbar">
    <div><strong>Feztra Certificate Pack</strong> — ${targetCerts.length} ${activeTab === "winner" ? "Winner" : "Participation"} Certificates Ready</div>
    <button onclick="window.print()">Print / Save All as PDF</button>
  </div>
  ${pagesHtml}
</body>
</html>`);
    printWin.document.close();
  };

  return (
    <div className="space-y-5">
      {/* Toast Notification */}
      {emailToast && (
        <div className="fixed bottom-5 right-5 z-50 flex items-center gap-2 rounded-2xl border border-emerald-200 bg-blue-950 px-4 py-3 text-xs font-semibold text-white shadow-xl">
          <CheckCircle2 className="h-4 w-4 text-emerald-400 flex-shrink-0" />
          <span>{emailToast}</span>
        </div>
      )}

      {/* BATCH SWITCHER: PARTICIPATION CERTIFICATES vs WINNER CERTIFICATES */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-2 ">
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => {
              onChangeTab("participation");
              setLightboxIndex(null);
            }}
            className={`flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition ${
              activeTab === "participation"
                ? "bg-blue-600 text-white "
                : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            }`}
          >
            <Users className="h-4 w-4" />
            <span>Participation</span>
            <span
              className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                activeTab === "participation"
                  ? "bg-white/20 text-white"
                  : "bg-slate-100 text-slate-600"
              }`}
            >
              {countOf("participation")}
            </span>
          </button>

          <button
            onClick={() => {
              onChangeTab("winner");
              setLightboxIndex(null);
            }}
            className={`flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition ${
              activeTab === "winner"
                ? "bg-amber-500 text-slate-950 "
                : "text-slate-600 hover:bg-amber-50 hover:text-amber-900"
            }`}
          >
            <Trophy className="h-4 w-4" />
            <span>Winners</span>
            <span
              className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                activeTab === "winner"
                  ? "bg-slate-950/15 text-slate-950"
                  : "bg-amber-100 text-amber-800"
              }`}
            >
              {winnerCerts.length}
            </span>
          </button>
          {HELPER_TABS.map(([type, label]) => (
            <button
              key={type}
              onClick={() => {
                onChangeTab(type);
                setLightboxIndex(null);
              }}
              className={`flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition ${
                activeTab === type ? "bg-blue-600 text-white" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              }`}
            >
              <span>{label}</span>
              <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${activeTab === type ? "bg-white/20 text-white" : "bg-slate-100 text-slate-600"}`}>
                {countOf(type)}
              </span>
            </button>
          ))}
        </div>

        <button
          onClick={onBackToEditor}
          className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-blue-50 hover:text-blue-700 transition"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Edit design</span>
        </button>
      </div>

      {/* EMPTY STATE FOR WINNER TAB OR PARTICIPATION TAB */}
      {activeList.length === 0 ? (
        <div className="rounded-3xl border border-slate-200 bg-white p-10 text-center space-y-4 ">
          <div
            className={`mx-auto flex h-14 w-14 items-center justify-center rounded-2xl ${
              activeTab === "winner"
                ? "bg-amber-50 text-amber-600"
                : "bg-blue-50 text-blue-600"
            }`}
          >
            {activeTab === "winner" ? (
              <Trophy className="h-7 w-7" />
            ) : (
              <Sparkles className="h-7 w-7" />
            )}
          </div>

          {activeTab === "winner" ? (
            <>
              <div className="space-y-1">
                <h3 className="font-semibold tracking-tight text-2xl text-slate-900">
                  {isLeaderboardFinalized
                    ? "No winner certificates yet"
                    : "Make the results final first"}
                </h3>
                <p className="text-xs text-slate-500 max-w-lg mx-auto">
                  Each one shows the place, squad and project from the final results.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                {!isLeaderboardFinalized ? (
                  <button
                    onClick={onGoToLeaderboard}
                    className="flex items-center gap-1.5 rounded-xl bg-slate-900 px-5 py-2.5 text-xs sm:text-sm font-semibold text-white hover:bg-slate-700 "
                  >
                    <Lock className="h-4 w-4" />
                    <span>Go to results</span>
                  </button>
                ) : (
                  <button
                    onClick={onGenerateWinners}
                    className="flex items-center gap-1.5 rounded-xl bg-amber-500 px-5 py-2.5 text-xs sm:text-sm font-semibold text-slate-950 hover:bg-amber-400 "
                  >
                    <Trophy className="h-4 w-4" />
                    <span>Make winner certificates</span>
                  </button>
                )}
              </div>
            </>
          ) : (
            <>
              <div className="space-y-1">
                <h3 className="font-semibold tracking-tight text-2xl text-slate-900">
                  {isHelperTab ? "No certificates here yet" : "No participation certificates yet"}
                </h3>
                <p className="text-xs text-slate-500 max-w-lg mx-auto">
                  {isHelperTab
                    ? "Add the names of the people who helped."
                    : "Everyone gets the same design with their own name and certificate number."}
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                <button
                  onClick={isHelperTab ? onMakeHelpers : onRegenerateParticipation}
                  className="flex items-center gap-1.5 rounded-xl bg-slate-900 px-5 py-2.5 text-xs sm:text-sm font-semibold text-white hover:bg-slate-700 "
                >
                  <Sparkles className="h-4 w-4" />
                  <span>Make certificates</span>
                </button>
              </div>
            </>
          )}
        </div>
      ) : (
        <>
          {/* TOP BANNER WITH BULK EMAIL DISPATCH + PRINT ALL PDF */}
          <div
            className={`rounded-2xl border p-5 sm:p-6 ${
              activeTab === "winner"
                ? "border-amber-300 bg-amber-400 text-slate-950"
                : "border-blue-200 bg-blue-600 text-white"
            }`}
          >
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="space-y-1.5">
                <div
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-0.5 text-xs font-semibold uppercase tracking-wider ${
                    activeTab === "winner"
                      ? "bg-slate-950/10 text-slate-950"
                      : "bg-white/15 text-blue-100"
                  }`}
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>
                    {activeTab === "winner"
                      ? "From the final results"
                      : isHelperTab
                      ? "For the people who helped"
                      : "One for each participant"}
                  </span>
                </div>
                <h3 className="font-semibold tracking-tight text-2xl sm:text-3xl leading-none">
                  {activeTab === "winner"
                    ?`${winnerCerts.length} winner certificates`
                    : `${activeList.length} ${isHelperTab ? "" : "participation "}certificate${activeList.length === 1 ? "" : "s"}`}
                </h3>
                <p
                  className={`text-xs max-w-2xl ${
                    activeTab === "winner" ? "text-slate-900/80" : "text-blue-100"
                  }`}
                >
                  {activeTab === "winner"
                    ? `${sentCount} of ${winnerCerts.length} emailed.`
                    : `${sentCount} of ${activeList.length} emailed.`}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={
                    activeTab === "winner" ? onGenerateWinners : isHelperTab ? onMakeHelpers : onRegenerateParticipation
                  }
                  className={`flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs sm:text-sm font-semibold transition ${
                    activeTab === "winner"
                      ? "bg-slate-950/10 border-slate-950/20 text-slate-950 hover:bg-slate-950/20"
                      : "bg-white/15 border-white/25 text-white hover:bg-white/25"
                  }`}
                >
                  <Sparkles className="h-4 w-4" />
                  <span>Refresh</span>
                </button>

                <button
                  type="button"
                  onClick={handleSendAllToTeamLeads}
                  disabled={isSendingEmails || teamLeadBatches.length === 0}
                  className="flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-emerald-600 transition disabled:opacity-60"
                >
                  <Send className="h-4 w-4" />
                  <span>
                    {isSendingEmails
                      ? "Sending"
                      : `Email team leads (${teamLeadBatches.length})`}
                  </span>
                </button>

                <button
                  onClick={openBulkEmailModal}
                  className={`flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs sm:text-sm font-semibold transition ${
                    activeTab === "winner"
                      ? "bg-slate-950 text-white hover:bg-slate-800"
                      : "bg-white/15 border border-white/25 text-white hover:bg-white/25"
                  }`}
                >
                  <Mail className="h-4 w-4" />
                  <span>Email ({activeList.length})</span>
                </button>

                <button
                  onClick={() => handlePrintAllBooklet(filtered)}
                  className="flex items-center gap-1.5 rounded-xl bg-white px-4 py-2 text-xs sm:text-sm font-semibold text-blue-800 hover:bg-blue-50 transition "
                >
                  <Printer className="h-4 w-4" />
                  <span>Print ({filtered.length})</span>
                </button>
                <button
                  type="button"
                  disabled={pdfJob.state === "running" || filtered.length === 0}
                  onClick={() => void startPdfJob(filtered, `certificates-${activeTab}.pdf`)}
                  className="flex items-center gap-1.5 rounded-xl bg-white px-4 py-2 text-xs sm:text-sm font-semibold text-blue-800 hover:bg-blue-50 transition disabled:opacity-60"
                >
                  <Download className="h-4 w-4" />
                  <span>One PDF ({filtered.length})</span>
                </button>
              </div>
            </div>
            {pdfJob.state !== "idle" && (
              <div role="status" className="mt-4 flex flex-wrap items-center gap-3 rounded-xl bg-white px-4 py-3 text-sm text-slate-900">
                {pdfJob.state === "running" ? (
                  <>
                    <span className="tabular-nums">Making the PDF: {pdfJob.done} of {pdfJob.total}. You can use other pages meanwhile. Keep this window open.</span>
                    <button type="button" onClick={cancelPdfJob} className="font-semibold underline underline-offset-4">Stop</button>
                  </>
                ) : pdfJob.state === "done" ? (
                  `The PDF with ${pdfJob.total} certificates is ready.`
                ) : (
                  "The PDF could not be made. Please try again."
                )}
              </div>
            )}
          </div>

          {/* SEARCH & GRID CONTROLS */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 ">
            <div className="relative flex-1 max-w-md">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search name, squad or certificate number"
                className="w-full rounded-xl border border-slate-300 bg-slate-50 pl-9 pr-3 py-2 text-xs text-slate-900 placeholder-slate-500 focus:border-blue-600 focus:bg-white focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-2 text-xs">
              <span className="text-slate-500 font-medium">
                Showing <strong>{filtered.length}</strong> of {activeList.length}
              </span>
              <div className="hidden md:flex items-center rounded-xl border border-slate-200 bg-slate-100 p-0.5">
                <button
                  onClick={() => setColumns(2)}
                  title="2 Columns"
                  className={`rounded-lg p-1.5 transition ${
                    columns === 2 ? "bg-white text-blue-600 " : "text-slate-500"
                  }`}
                >
                  <Grid2x2 className="h-4 w-4" />
                </button>
                <button
                  onClick={() => setColumns(3)}
                  title="3 Columns"
                  className={`rounded-lg p-1.5 transition ${
                    columns === 3 ? "bg-white text-blue-600 " : "text-slate-500"
                  }`}
                >
                  <Grid3x3 className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>

          {/* CERTIFICATES GALLERY GRID */}
          {filtered.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center text-xs text-slate-500 space-y-2 ">
              <Award className="h-8 w-8 text-slate-500 mx-auto" />
              <p>No certificates match &ldquo;{searchQuery}&rdquo;.</p>
              <button
                onClick={() => setSearchQuery("")}
                className="text-blue-600 font-semibold hover:underline"
              >
                Clear search
              </button>
            </div>
          ) : (
            <div
              className={`grid gap-4 ${
                columns === 2
                  ? "grid-cols-1 md:grid-cols-2"
                  : "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3"
              }`}
            >
              {filtered.map((cert, idx) => {
                const isWinnerCard = cert.batchType === "winner";
                const isSent = Boolean(cert.emailSentAt);
                const linkedInUrl = generateLinkedInCertificateUrl({
                  certificateCode: cert.recipient.certificateCode,
                  eventName: cert.eventTitle,
                  // The college that gives the certificate, not the one the student studies at.
                  institutionName: currentUser?.institution || "Feztra",
                  issueDate: cert.recipient.issueDate,
                  verificationUrl: buildCertificateVerifyUrl(cert.recipient.certificateCode),
                });

                return (
                  <div
                    key={cert.id}
                    className={`group rounded-2xl border bg-white overflow-hidden hover:transition flex flex-col ${
                      isWinnerCard
                        ? "border-amber-200 hover:border-amber-400"
                        : "border-slate-200 hover:border-blue-400"
                    }`}
                  >
                    {/* Live Rendered Certificate Preview */}
                    <div
                      onClick={() => setLightboxIndex(idx)}
                      className="relative cursor-pointer bg-slate-100 border-b border-slate-100 overflow-hidden"
                    >
                      <CertificateCanvasRenderer
                        config={cert.templateSnapshot}
                        recipient={cert.recipient}
                        eventTitle={cert.eventTitle}
                        interactive={false}
                      />
                      <div className="absolute top-2.5 left-2.5 rounded-lg bg-slate-900/75 px-2 py-0.5 text-xs font-semibold text-white backdrop-blur-sm">
                        {isWinnerCard && cert.recipient.leaderboardRank
                          ? `Place ${cert.recipient.leaderboardRank}`
                          : `#${String(idx + 1).padStart(2, "0")}`}
                      </div>
                      {cert.revokedAt ? (
                        <div className="absolute top-2.5 right-2.5 rounded-lg bg-rose-600/95 px-2 py-0.5 text-xs font-semibold text-white flex items-center gap-1 backdrop-blur-sm">
                          <Ban className="h-3 w-3" />
                          <span>Revoked</span>
                        </div>
                      ) : isSent && (
                        <div className="absolute top-2.5 right-2.5 rounded-lg bg-emerald-600/90 px-2 py-0.5 text-xs font-semibold text-white flex items-center gap-1 backdrop-blur-sm">
                          <CheckCircle2 className="h-3 w-3" />
                          <span>Sent</span>
                        </div>
                      )}
                      <div className="absolute inset-0 bg-blue-950/0 group-hover:bg-blue-950/20 transition flex items-center justify-center opacity-0 group-hover:opacity-100">
                        <span className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3.5 py-2 text-xs font-semibold text-slate-900 shadow-lg">
                          <Eye className="h-3.5 w-3.5 text-blue-600" />
                          View
                        </span>
                      </div>
                    </div>

                    {/* Card Details */}
                    <div className="p-3.5 space-y-2.5 flex-1 flex flex-col justify-between">
                      <div className="space-y-1">
                        <div className="flex items-start justify-between gap-2">
                          <h4 className="font-semibold tracking-tight text-lg text-slate-900 leading-tight truncate">
                            {cert.recipient.name}
                          </h4>
                          <span
                            className={`flex-shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold uppercase ${
                              isWinnerCard
                                ? "bg-amber-100 text-amber-800 border border-amber-200"
                                : "bg-blue-50 text-blue-700 border border-blue-200"
                            }`}
                          >
                            {isWinnerCard
                              ? `Place ${cert.recipient.leaderboardRank || 1}`
                              : { participation: "Participant", winner: "Winner", judge: "Judge", mentor: "Mentor", volunteer: "Volunteer" }[activeTab]}
                          </span>
                        </div>

                        {/* Registered Email ID */}
                        <div className="flex items-center gap-1 text-xs text-blue-700 font-medium truncate">
                          <Mail className="h-3 w-3 flex-shrink-0 text-blue-500" />
                          <span className="truncate">{cert.recipient.email}</span>
                        </div>

                        {isWinnerCard ? (
                          <div className="space-y-0.5 pt-0.5 text-xs">
                            <div className="font-semibold text-amber-800 truncate">
                              {cert.recipient.leaderboardPlace}
                            </div>
                            <div className="text-slate-600 truncate">
                              Team: <strong>{cert.recipient.teamName}</strong>
                            </div>
                            {cert.recipient.projectTitle && (
                              <div className="text-slate-500 truncate">
                                Project: {cert.recipient.projectTitle}
                              </div>
                            )}
                          </div>
                        ) : (
                          <div className="text-xs text-slate-500 truncate">
                            {[cert.recipient.teamName, cert.recipient.collegeName].filter((x) => x && x !== ".").join(", ")}
                          </div>
                        )}

                        <div className="text-xs font-medium text-slate-500 tabular-nums">
                          {cert.recipient.certificateCode}
                        </div>
                      </div>

                      {/* Quick Actions: View, Email, PNG, SVG, LinkedIn */}
                      <div className="flex items-center gap-1.5 pt-2 border-t border-slate-100 text-xs">
                        <button
                          onClick={() => setLightboxIndex(idx)}
                          className="flex-1 flex items-center justify-center gap-1 rounded-lg bg-slate-900 py-1.5 font-semibold text-white hover:bg-slate-700 transition"
                        >
                          <Eye className="h-3 w-3" />
                          <span>View</span>
                        </button>
                        <button
                          onClick={() => handleSingleEmailDispatch(cert)}
                          title={`Send certificate to ${cert.recipient.email}`}
                          className={`flex items-center justify-center gap-1 rounded-lg border px-2 py-1.5 font-semibold transition ${
                            isSent
                              ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                              : "border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100"
                          }`}
                        >
                          <Send className="h-3 w-3" />
                          <span>{isSent ? "Sent" : "Email"}</span>
                        </button>
                        <button
                          onClick={() => handleDownloadPng(cert)}
                          disabled={downloadingId === cert.id}
                          title="Download PNG"
                          className="flex items-center justify-center rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 font-semibold text-slate-700 hover:bg-blue-50 hover:text-blue-700 transition"
                        >
                          <FileImage className="h-3 w-3" />
                        </button>
                        <button
                          onClick={() => handleDownloadSvg(cert)}
                          title="Download SVG"
                          className="flex items-center justify-center rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 font-semibold text-slate-700 hover:bg-blue-50 hover:text-blue-700 transition"
                        >
                          <FileCode2 className="h-3 w-3" />
                        </button>
                        <a
                          href={linkedInUrl}
                          target="_blank"
                          rel="noreferrer"
                          title="Add to LinkedIn"
                          className="flex items-center justify-center rounded-lg border border-slate-200 bg-slate-50 p-1.5 text-blue-600 hover:bg-blue-50 transition"
                        >
                          <ExternalLink className="h-3 w-3" />
                        </a>
                        <button
                          type="button"
                          onClick={() =>
                            cert.revokedAt
                              ? reinstateCertificate(cert.recipient.certificateCode)
                              : revokeCertificate(cert.recipient.certificateCode, "Revoked by organizer")
                          }
                          title={cert.revokedAt ? "Restore certificate" : "Revoke certificate"}
                          className={`flex items-center justify-center rounded-lg border p-1.5 transition ${
                            cert.revokedAt
                              ? "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                              : "border-rose-200 bg-rose-50 text-rose-600 hover:bg-rose-100"
                          }`}
                        >
                          {cert.revokedAt ? (
                            <RotateCcw className="h-3 w-3" />
                          ) : (
                            <Ban className="h-3 w-3" />
                          )}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* FULL-SCREEN LIGHTBOX MODAL */}
      {activeLightboxCert && lightboxIndex !== null && (
        <div
          onClick={() => setLightboxIndex(null)}
          className="ws-scrim fixed inset-0 !mt-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-5xl rounded-3xl border border-blue-200 bg-white p-5 sm:p-6 shadow-2xl space-y-4 max-h-[92dvh] overflow-y-auto"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <div className="flex items-center gap-2">
                  <span
                    className={`rounded-lg px-2 py-0.5 text-xs font-semibold ${
                      activeLightboxCert.batchType === "winner"
                        ? "bg-amber-500 text-slate-950"
                        : "bg-blue-600 text-white"
                    }`}
                  >
                    {lightboxIndex + 1} / {filtered.length}
                  </span>
                  <h3 className="font-semibold tracking-tight text-2xl text-slate-900 uppercase">
                    {activeLightboxCert.recipient.name}
                  </h3>
                  {activeLightboxCert.emailSentAt && (
                    <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-xs font-semibold text-emerald-700">
                      Emailed
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-sm text-slate-600">
                  {[activeLightboxCert.recipient.email, activeLightboxCert.recipient.teamName].filter(Boolean).join(", ")}
                </p>
                <p className="text-sm tabular-nums text-slate-600">{activeLightboxCert.recipient.certificateCode}</p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => setLightboxIndex(Math.max(0, lightboxIndex - 1))}
                  disabled={lightboxIndex === 0}
                  className="flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40 transition"
                >
                  <ChevronLeft className="h-4 w-4" />
                  <span>Prev</span>
                </button>
                <button
                  onClick={() =>
                    setLightboxIndex(Math.min(filtered.length - 1, lightboxIndex + 1))
                  }
                  disabled={lightboxIndex === filtered.length - 1}
                  className="flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40 transition"
                >
                  <span>Next</span>
                  <ChevronRight className="h-4 w-4" />
                </button>
                <button
                  onClick={() => setLightboxIndex(null)}
                  className="rounded-xl p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800 transition"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            <div className="rounded-2xl overflow-hidden border border-slate-200 shadow-lg bg-slate-100">
              <CertificateCanvasRenderer
                config={activeLightboxCert.templateSnapshot}
                recipient={activeLightboxCert.recipient}
                eventTitle={activeLightboxCert.eventTitle}
                interactive={false}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={() => handleSingleEmailDispatch(activeLightboxCert)}
                  className="flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-emerald-700 transition "
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>Send to {activeLightboxCert.recipient.email}</span>
                </button>
                <a
                  href={buildMailtoLink(activeLightboxCert)}
                  className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition"
                >
                  <Mail className="h-3.5 w-3.5 text-blue-600" />
                  <span>Open in mail app</span>
                </a>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={() => handlePrintAllBooklet([activeLightboxCert])}
                  className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition"
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span>Print / PDF</span>
                </button>
                <button
                  onClick={() => handleDownloadSvg(activeLightboxCert)}
                  className="flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs sm:text-sm font-semibold text-blue-800 hover:bg-blue-100 transition"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>SVG</span>
                </button>
                <button
                  onClick={() => handleDownloadPng(activeLightboxCert)}
                  className="flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-slate-700 transition "
                >
                  <FileImage className="h-3.5 w-3.5" />
                  <span>PNG</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* BULK EMAIL DISPATCH MODAL */}
      {isEmailModalOpen && (
        <div
          onClick={() => !isSendingEmails && setIsEmailModalOpen(false)}
          className="ws-scrim fixed inset-0 !mt-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl max-h-[90dvh] overflow-y-auto rounded-3xl border border-slate-200 bg-white p-5 sm:p-6 shadow-2xl space-y-5 text-xs"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="font-semibold tracking-tight text-2xl text-slate-900 uppercase">
                  Send {activeTab === "winner" ? "winner " : isHelperTab ? "" : "participation "}certificates by email ({activeList.length})
                </h3>
                <p className="text-slate-500 text-xs">
                  Each student gets a link to their own certificate.
                </p>
              </div>
              <button
                onClick={() => setIsEmailModalOpen(false)}
                className="rounded-xl p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Delivery Mode Switcher: Team Lead Bundles vs Individual Emails */}
            <div className="flex rounded-xl bg-slate-100 p-1 text-xs font-semibold text-slate-600">
              <button
                type="button"
                onClick={() => setEmailDispatchMode("team_leads")}
                className={`flex-1 py-2 rounded-lg transition ${
                  emailDispatchMode === "team_leads"
                    ? "bg-white text-blue-700 "
                    : "hover:text-slate-900"
                }`}
              >
                To team leads ({teamLeadBatches.length} Squads)
              </button>
              <button
                type="button"
                onClick={() => setEmailDispatchMode("individual")}
                className={`flex-1 py-2 rounded-lg transition ${
                  emailDispatchMode === "individual"
                    ? "bg-white text-blue-700 "
                    : "hover:text-slate-900"
                }`}
              >
                To each student ({activeList.length} Students)
              </button>
            </div>

            <div className="space-y-1.5">
              <label className="font-semibold text-slate-700">Subject</label>
              <input
                type="text"
                value={emailSubject}
                onChange={(e) => setEmailSubject(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
              />
            </div>

            {/* Live Progress Bar */}
            {(isSendingEmails || sendProgress === 100) && (
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 space-y-2">
                <div className="flex items-center justify-between text-xs font-semibold text-emerald-800">
                  <span className="flex items-center gap-1.5">
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    {sendProgress === 100
                      ? emailDispatchMode === "team_leads"
                        ? `All ${activeList.length} certificates sent to ${teamLeadBatches.length} team leads`
                        : `All ${activeList.length} certificates sent`
                      : `Sending`}
                  </span>
                  <span className="tabular-nums">{sendProgress}%</span>
                </div>
                <div className="h-2 w-full rounded-full bg-emerald-200 overflow-hidden">
                  <div
                    style={{ width: `${sendProgress}%`}}
                    className="h-full bg-emerald-600 transition-colors duration-300"
                  />
                </div>
              </div>
            )}

            {/* Recipients Preview Table */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-700">
                  {emailDispatchMode === "team_leads"
                    ?`${teamLeadBatches.length} team leads, ${activeList.length} people`
                    : `${activeList.length} people`}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    onClick={handleCopyAllEmails}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-blue-50 hover:text-blue-700"
                  >
                    <Copy className="h-3 w-3" />
                    <span>Copy emails</span>
                  </button>
                  <button
                    onClick={handleDownloadDispatchCsv}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-blue-50 hover:text-blue-700"
                  >
                    <FileSpreadsheet className="h-3 w-3" />
                    <span>Export CSV</span>
                  </button>
                </div>
              </div>

              <div className="max-h-56 overflow-y-auto rounded-2xl border border-slate-200">
                {emailDispatchMode === "team_leads" ? (
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 bg-slate-100 text-xs font-semibold uppercase text-slate-500">
                      <tr>
                        <th className="px-3 py-2">Squad &amp; Team Lead</th>
                        <th className="px-3 py-2">Lead Email</th>
                        <th className="px-3 py-2">Members</th>
                        <th className="px-3 py-2 text-right">Mailto</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                      {teamLeadBatches.map((batch) => (
                        <tr key={batch.teamKey} className="hover:bg-blue-50/40">
                          <td className="px-3 py-2">
                            <div className="font-semibold text-slate-900">{batch.teamName}</div>
                            <div className="text-xs text-slate-500">Lead: {batch.leaderName}</div>
                          </td>
                          <td className="px-3 py-2 text-blue-700">
                            {batch.leaderEmail || "No email saved"}
                          </td>
                          <td className="px-3 py-2 text-slate-600 max-w-[180px] truncate">
                            {batch.memberCerts.map((m) => m.recipient.name).join(", ")}
                          </td>
                          <td className="px-3 py-2 text-right">
                            {batch.leaderEmail && (
                              <a
                                href={buildTeamLeadMailtoLink(
                                  batch,
                                  typeof window !== "undefined" ? window.location.origin : SITE_URL
                                )}
                                className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-100"
                              >
                                <Mail className="h-3 w-3" />
                                <span>Mail app</span>
                              </a>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 bg-slate-100 text-xs font-semibold uppercase text-slate-500">
                      <tr>
                        <th className="px-3 py-2">Student</th>
                        <th className="px-3 py-2">Registered Email</th>
                        <th className="px-3 py-2">
                          {activeTab === "winner" ? "Place & Project" : "Cert ID"}
                        </th>
                        <th className="px-3 py-2 text-right">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                      {activeList.map((c) => (
                        <tr key={c.id} className="hover:bg-blue-50/40">
                          <td className="px-3 py-2 font-semibold text-slate-900">
                            {c.recipient.name}
                          </td>
                          <td className="px-3 py-2 text-blue-700">
                            {c.recipient.email}
                          </td>
                          <td className="px-3 py-2 text-slate-600 max-w-[180px] truncate">
                            {activeTab === "winner"
                              ? `${c.recipient.leaderboardPlace}, ${c.recipient.teamName}`
                              : c.recipient.certificateCode}
                          </td>
                          <td className="px-3 py-2 text-right">
                            {c.emailSentAt ? (
                              <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-700">
                                Sent
                              </span>
                            ) : (
                              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-500">
                                Ready
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
              <button
                onClick={() => setIsEmailModalOpen(false)}
                className="rounded-xl border border-slate-200 px-4 py-2 font-semibold text-slate-600 hover:bg-slate-50"
              >
                Close
              </button>
              <button
                onClick={handleBulkEmailSend}
                disabled={isSendingEmails}
                className="flex items-center gap-1.5 rounded-xl bg-emerald-600 px-5 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
              >
                <Send className="h-4 w-4" />
                <span>
                  {isSendingEmails
                    ? "Sending"
                    : emailDispatchMode === "team_leads"
                    ? `Send ${activeList.length} certificates to ${teamLeadBatches.length} team leads`
                    : `Send ${activeList.length} certificates`}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
