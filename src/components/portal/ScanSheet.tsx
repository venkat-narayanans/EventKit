"use client";

import React, { useEffect, useRef, useState } from "react";
import { ImageUp } from "lucide-react";
import { ensureNativeCameraPermission } from "@/lib/mobileNative";
import { buildAppUrl } from "@/lib/navigation";
import { parsePosterCode } from "@/lib/portalScope";
import { decodeQrFromImageFile, decodeQrFromVideoFrame } from "@/lib/qrScanner";
import { Sheet } from "./Sheet";
import { Notice, pbtn } from "./ui";

/** Reads the code on an event poster and opens that organisation's events. */
export const ScanSheet: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [live, setLive] = useState(false);

  const open = (raw: string): boolean => {
    const code = parsePosterCode(raw);
    if (!code) {
      setMessage(
        raw.startsWith("FESTRA|")
          ? "That is an admit pass. Scan the code on the event's poster."
          : "That code is not from a Feriapass event poster."
      );
      return false;
    }
    window.location.assign(buildAppUrl({ view: "portal", eventId: code.event, orgId: code.org }));
    return true;
  };
  const openRef = useRef(open);
  openRef.current = open;

  useEffect(() => {
    let stream: MediaStream | null = null;
    let timer: number | undefined;
    let stopped = false;
    const canvas = document.createElement("canvas");

    void (async () => {
      try {
        if (!(await ensureNativeCameraPermission())) throw new Error("blocked");
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" } },
          audio: false,
        });
        const video = videoRef.current;
        if (stopped || !video) return stream.getTracks().forEach((t) => t.stop());
        video.srcObject = stream;
        await video.play();
        setLive(true);
        timer = window.setInterval(() => {
          const raw = decodeQrFromVideoFrame(video, canvas);
          if (raw && openRef.current(raw)) window.clearInterval(timer);
        }, 200);
      } catch {
        if (!stopped) {
          setMessage("The camera is not available here. Allow it in your browser settings, or choose a photo of the poster.");
        }
      }
    })();

    return () => {
      stopped = true;
      window.clearInterval(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const fromPhoto = async (file?: File) => {
    if (!file) return;
    const raw = await decodeQrFromImageFile(file).catch(() => null);
    if (raw) open(raw);
    else setMessage("No code found in that photo. Try a closer, sharper one.");
  };

  return (
    <Sheet title="Scan a poster" onClose={onClose}>
      <div className="space-y-4">
        <div className="relative aspect-square overflow-hidden rounded-3xl bg-slate-900">
          <video ref={videoRef} playsInline muted className="h-full w-full object-cover" />
          <div className="pointer-events-none absolute inset-[16%] rounded-3xl border-[3px] border-amber-400" />
          {!live && !message && (
            <p className="absolute inset-0 flex items-center justify-center text-sm text-white">Opening the camera</p>
          )}
        </div>
        {message ? <Notice>{message}</Notice> : <p className="text-center text-sm text-slate-600">Hold the poster&apos;s QR code inside the square.</p>}
        <label className={`${pbtn.secondary} w-full cursor-pointer focus-within:outline focus-within:outline-2 focus-within:outline-blue-600`}>
          <ImageUp className="h-5 w-5" />
          Choose a photo
          <input
            type="file"
            accept="image/*"
            className="sr-only"
            onChange={(e) => {
              void fromPhoto(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </label>
      </div>
    </Sheet>
  );
};
