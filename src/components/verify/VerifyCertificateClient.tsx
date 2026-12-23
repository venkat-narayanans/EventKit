"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useStore } from "@/lib/store";
import { CERTIFICATE_TEMPLATES } from "@/lib/certificate";
import { CertificateVerificationRecord, GeneratedCertificate } from "@/types";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { CertificateCanvasRenderer } from "@/components/organizer/CertificateCanvasRenderer";
import { saveOrShareGeneratedFile } from "@/lib/mobileNative";
import {
  generateLinkedInCertificateUrl,
  renderCertificateToPngDataUrl,
  renderCertificateToSvg,
} from "@/lib/certificate";
import { buildCertificateVerifyUrl } from "@/lib/qr";
import {
  ShieldCheck,
  ShieldAlert,
  Award,
  Download,
  FileCode2,
  Printer,
  Search,
  AlertCircle,
  ArrowLeft,
  Building,
  Calendar,
  Hash,
  ExternalLink,
  Share2,
  Check,
} from "lucide-react";

export const VerifyCertificateClient: React.FC<{ code: string }> = ({ code }) => {
  const router = useRouter();
  const { generatedCertificates } = useStore();

  const rawCode = decodeURIComponent(code || "").trim();
  const [lookupInput, setLookupInput] = useState(rawCode === "LOOKUP" ? "" : rawCode);
  const [isDownloading, setIsDownloading] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const [cloudRecord, setCloudRecord] = useState<CertificateVerificationRecord | null>(null);
  const [lookupFailed, setLookupFailed] = useState(false);
  const [isLookingUpCloud, setIsLookingUpCloud] = useState(false);

  const localCert = generatedCertificates.find(
    (c) => c.recipient.certificateCode.toLowerCase() === rawCode.toLowerCase()
  );

  // Only the server can confirm a certificate. A copy on this device proves nothing.
  useEffect(() => {
    setCloudRecord(null);
    setLookupFailed(false);
    if (!rawCode || rawCode === "LOOKUP") return;
    let cancelled = false;
    setIsLookingUpCloud(true);
    fetch(`/api/workspace?verifyCode=${encodeURIComponent(rawCode)}`, {
      cache: "no-store",
    })
      .then((res) => {
        if (!res.ok) throw new Error("lookup failed");
        return res.json();
      })
      .then((data: { ok?: boolean; certificate?: CertificateVerificationRecord | null } | null) => {
        if (!cancelled && data?.ok && data.certificate) {
          setCloudRecord(data.certificate);
        }
      })
      .catch(() => {
        if (!cancelled) setLookupFailed(true);
      })
      .finally(() => {
        if (!cancelled) setIsLookingUpCloud(false);
      });
    return () => {
      cancelled = true;
    };
  }, [rawCode]);

  const matchedCert: GeneratedCertificate | undefined =
    (cloudRecord
      ? {
          id: cloudRecord.id,
          eventId: cloudRecord.eventId,
          eventTitle: cloudRecord.eventTitle,
          batchType: cloudRecord.batchType,
          generatedAt: cloudRecord.issueDate,
          revokedAt: cloudRecord.revokedAt,
          revocationReason: cloudRecord.revocationReason,
          // The original artwork is only on the organizer's device.
          templateSnapshot: localCert?.templateSnapshot || {
            eventId: cloudRecord.eventId,
            ...CERTIFICATE_TEMPLATES[0].config,
            elements: CERTIFICATE_TEMPLATES[0].config.elements.map((el) => ({ ...el })),
          },
          recipient: {
            id: cloudRecord.id,
            name: cloudRecord.recipientName,
            email: "",
            teamName: cloudRecord.teamName,
            collegeName: cloudRecord.collegeName,
            awardRole: cloudRecord.awardRole,
            projectTitle: cloudRecord.projectTitle,
            leaderboardPlace: cloudRecord.leaderboardPlace,
            certificateType: cloudRecord.batchType,
            certificateCode: cloudRecord.certificateCode,
            verificationHash: cloudRecord.verificationHash,
            issueDate: cloudRecord.issueDate,
            source: "registration",
          },
        }
      : undefined);

  const handleLookup = (e: React.FormEvent) => {
    e.preventDefault();
    if (!lookupInput.trim()) return;
    router.push(`/verify/${encodeURIComponent(lookupInput.trim())}`);
  };

  const handleDownloadPng = async () => {
    if (!matchedCert) return;
    setIsDownloading(true);
    try {
      const dataUrl = await renderCertificateToPngDataUrl(
        matchedCert.templateSnapshot,
        matchedCert.recipient,
        matchedCert.eventTitle,
        2
      );
      await saveOrShareGeneratedFile({
        filename: `${matchedCert.recipient.certificateCode}_${matchedCert.recipient.name.replace(/\s+/g, "_")}.png`,
        dataUrl,
        mimeType: "image/png",
        shareTitle: `${matchedCert.recipient.name} — Verified FESTRA Certificate`,
      });
    } finally {
      setIsDownloading(false);
    }
  };

  const handleDownloadSvg = () => {
    if (!matchedCert) return;
    const svg = renderCertificateToSvg(
      matchedCert.templateSnapshot,
      matchedCert.recipient,
      matchedCert.eventTitle
    );
    void saveOrShareGeneratedFile({
      filename: `${matchedCert.recipient.certificateCode}.svg`,
      textContent: svg,
      mimeType: "image/svg+xml;charset=utf-8",
      shareTitle: `${matchedCert.recipient.name} — Verified FESTRA Certificate (SVG)`,
    });
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 font-sans">
      <header className="sticky top-0 z-40 w-full border-b border-slate-200 bg-white/80 backdrop-blur-xl">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <Link href="/" className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-[10px] bg-gradient-to-b from-blue-500 to-blue-600 flex items-center justify-center text-white font-extrabold tracking-tight text-lg shadow-sm">
              F
            </div>
            <span className="font-extrabold tracking-tight text-2xl tracking-wide text-slate-900 uppercase">
              FESTRA<span className="text-blue-600">.</span>
            </span>
          </Link>

          <form onSubmit={handleLookup} className="flex items-center gap-2 flex-1 max-w-sm">
            <div className="relative flex-1">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={lookupInput}
                onChange={(e) => setLookupInput(e.target.value)}
                placeholder="Enter Certificate Code..."
                className="w-full rounded-full border border-slate-200 bg-slate-50 pl-8 pr-3 py-1.5 text-xs focus:bg-white focus:border-blue-600 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              className="rounded-full bg-blue-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-blue-700 transition"
            >
              Verify
            </button>
          </form>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Breadcrumbs
            items={[
              { label: "Home", href: "/" },
              { label: "Verify Credential", href: `/verify/${encodeURIComponent(rawCode || "LOOKUP")}` },
            ]}
          />
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-blue-600 transition"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to FESTRA Home</span>
          </Link>
        </div>

        {matchedCert ? (
          matchedCert.revokedAt ? (
            <div className="rounded-3xl border border-rose-200 bg-white p-8 sm:p-10 text-center space-y-4 shadow-sm max-w-xl mx-auto">
              <div className="mx-auto h-12 w-12 rounded-2xl bg-rose-50 border border-rose-200 flex items-center justify-center text-rose-600">
                <ShieldAlert className="h-6 w-6" />
              </div>
              <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 border border-rose-200 px-3 py-0.5 text-xs font-semibold text-rose-700">
                Credential Revoked
              </span>
              <h1 className="font-extrabold tracking-tight text-2xl sm:text-3xl text-slate-900">
                Certificate Revoked
              </h1>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                Credential <strong className="text-slate-900 tabular-nums">{matchedCert.recipient.certificateCode}</strong>{" "}
                issued to <strong>{matchedCert.recipient.name}</strong> for{" "}
                <strong>{matchedCert.eventTitle}</strong> was revoked on{" "}
                {new Date(matchedCert.revokedAt).toLocaleDateString()}.
              </p>
              {matchedCert.revocationReason && (
                <div className="rounded-xl border border-rose-100 bg-rose-50/70 px-4 py-2 text-xs text-rose-800">
                  Reason: {matchedCert.revocationReason}
                </div>
              )}
            </div>
          ) : (
          <div className="space-y-6">
            <div className="rounded-3xl border border-emerald-200 bg-white p-6 sm:p-8 shadow-sm space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 pb-5">
                <div className="flex items-center gap-3">
                  <div className="h-12 w-12 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-600 shrink-0">
                    <ShieldCheck className="h-6 w-6" />
                  </div>
                  <div>
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
                      Cryptographically Verified Credential
                    </span>
                    <h1 className="font-extrabold tracking-tight text-2xl sm:text-3xl text-slate-900 uppercase mt-1">
                      {matchedCert.recipient.name}
                    </h1>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={generateLinkedInCertificateUrl({
                      certificateCode: matchedCert.recipient.certificateCode,
                      eventName: matchedCert.eventTitle,
                      institutionName: matchedCert.recipient.collegeName || "FESTRA",
                      issueDate: matchedCert.recipient.issueDate,
                      verificationUrl: buildCertificateVerifyUrl(
                        matchedCert.recipient.certificateCode
                      ),
                    })}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#0A66C2] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#004182] transition shadow-sm"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>Add to LinkedIn</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      const shareUrl = buildCertificateVerifyUrl(
                        matchedCert.recipient.certificateCode
                      );
                      navigator.clipboard?.writeText(shareUrl).catch(() => {});
                      setLinkCopied(true);
                      setTimeout(() => setLinkCopied(false), 2000);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition"
                  >
                    {linkCopied ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                        <span className="text-emerald-700">Link Copied</span>
                      </>
                    ) : (
                      <>
                        <Share2 className="h-3.5 w-3.5" />
                        <span>Share Link</span>
                      </>
                    )}
                  </button>
                  <button
                    onClick={handleDownloadPng}
                    disabled={isDownloading}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-700 transition shadow-sm disabled:opacity-60"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>{isDownloading ? "Rendering..." : "Download PNG"}</span>
                  </button>
                  <button
                    onClick={handleDownloadSvg}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition"
                  >
                    <FileCode2 className="h-3.5 w-3.5" />
                    <span>SVG</span>
                  </button>
                  <button
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    <span>Print</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <div className="rounded-2xl bg-slate-50 border border-slate-100 p-3.5 space-y-1">
                  <div className="text-[10px] font-bold uppercase text-slate-400 flex items-center gap-1">
                    <Award className="h-3 w-3 text-blue-600" />
                    Award / Recognition
                  </div>
                  <div className="font-bold text-slate-900">
                    {matchedCert.recipient.leaderboardPlace || matchedCert.recipient.awardRole}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {matchedCert.eventTitle}
                  </div>
                </div>

                <div className="rounded-2xl bg-slate-50 border border-slate-100 p-3.5 space-y-1">
                  <div className="text-[10px] font-bold uppercase text-slate-400 flex items-center gap-1">
                    <Building className="h-3 w-3 text-blue-600" />
                    Squad &amp; Institution
                  </div>
                  <div className="font-bold text-slate-900">
                    {matchedCert.recipient.teamName}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {matchedCert.recipient.collegeName}
                  </div>
                </div>

                <div className="rounded-2xl bg-slate-50 border border-slate-100 p-3.5 space-y-1">
                  <div className="text-[10px] font-bold uppercase text-slate-400 flex items-center gap-1">
                    <Calendar className="h-3 w-3 text-blue-600" />
                    Issue Date
                  </div>
                  <div className="font-bold text-slate-900">
                    {matchedCert.recipient.issueDate}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {matchedCert.recipient.projectTitle || "Verified Official Issue"}
                  </div>
                </div>

                <div className="rounded-2xl bg-slate-50 border border-slate-100 p-3.5 space-y-1">
                  <div className="text-[10px] font-bold uppercase text-slate-400 flex items-center gap-1">
                    <Hash className="h-3 w-3 text-blue-600" />
                    Verification Hash
                  </div>
                  <div className="font-bold text-slate-900 tabular-nums truncate">
                    {matchedCert.recipient.certificateCode}
                  </div>
                  <div className="text-[11px] font-medium text-emerald-700 tabular-nums truncate">
                    {matchedCert.recipient.verificationHash}
                  </div>
                </div>
              </div>
            </div>

            <div className="rounded-3xl border border-slate-200 bg-white p-4 sm:p-6 shadow-sm overflow-hidden">
              <CertificateCanvasRenderer
                config={matchedCert.templateSnapshot}
                recipient={matchedCert.recipient}
                eventTitle={matchedCert.eventTitle}
                interactive={false}
              />
            </div>
          </div>
          )
        ) : (
          <div className="rounded-3xl border border-amber-200 bg-white p-8 sm:p-12 text-center space-y-4 shadow-sm max-w-xl mx-auto">
            <div className="mx-auto h-12 w-12 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600">
              <AlertCircle className="h-6 w-6" />
            </div>
            <h1 className="font-extrabold tracking-tight text-2xl sm:text-3xl text-slate-900 uppercase">
              {isLookingUpCloud
                ? "Checking Verification Registry..."
                : rawCode === "LOOKUP"
                ? "Verify a FESTRA Certificate"
                : lookupFailed
                ? "Could Not Check This Certificate"
                : "Certificate Not Found in Registry"}
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              {rawCode === "LOOKUP"
                ? "Enter a FESTRA certificate ID in the search bar above (for example, FST-2026-0001) to inspect its authenticity, verification hash, and downloadable credential."
                : lookupFailed
                ? "The certificate registry cannot be reached right now. Check your connection and reload this page."
                : (
                  <>
                    No issued certificate matching code{" "}
                    <span className="font-bold text-slate-900 tabular-nums">
                      {rawCode || "N/A"}
                    </span>{" "}
                    was issued on FESTRA. Check the code for typing mistakes, or ask the organizer who issued it.
                  </>
                )}
            </p>
          </div>
        )}
      </main>
    </div>
  );
};
