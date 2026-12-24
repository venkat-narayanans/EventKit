"use client";

import React, { useEffect, useState } from "react";
import { Check, Copy, MoreVertical, Share, X } from "lucide-react";
import { FestraMark } from "@/components/FestraMark";
import {
  BeforeInstallPromptEvent,
  clearEarlyCapturedInstallPrompt,
  detectDeviceEnvironment,
  getEarlyCapturedInstallPrompt,
  getStoreDownloadLinks,
} from "@/lib/appInstallAndAlerts";
import { Sheet } from "./Sheet";
import { Notice, pbtn } from "./ui";

const DISMISSED_KEY = "festra-install-dismissed";

/** Adding Feriapass to the home screen: the browser's own prompt, or steps to follow. */
export function useInstallApp() {
  const [env, setEnv] = useState<ReturnType<typeof detectDeviceEnvironment> | null>(null);
  const [prompt, setPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [showSteps, setShowSteps] = useState(false);
  const [dismissed, setDismissed] = useState(true);
  const [installed, setInstalled] = useState(false);

  useEffect(() => {
    setEnv(detectDeviceEnvironment());
    setPrompt(getEarlyCapturedInstallPrompt());
    try {
      setDismissed(window.localStorage.getItem(DISMISSED_KEY) === "1");
    } catch {
      setDismissed(false);
    }
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setPrompt(e as BeforeInstallPromptEvent);
    };
    const onReady = () => setPrompt(getEarlyCapturedInstallPrompt());
    const onInstalled = () => {
      clearEarlyCapturedInstallPrompt();
      setPrompt(null);
      setShowSteps(false);
      setInstalled(true);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("festra-install-ready", onReady);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("festra-install-ready", onReady);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const install = async () => {
    const native = prompt || getEarlyCapturedInstallPrompt();
    if (native) {
      try {
        await native.prompt();
        const choice = await native.userChoice;
        clearEarlyCapturedInstallPrompt();
        setPrompt(null);
        if (choice.outcome === "accepted") setInstalled(true);
        return;
      } catch {
        // Fall through to the written steps.
      }
    }
    const store = getStoreDownloadLinks();
    const link = env?.isIos ? store.iosStoreUrl : store.androidPlayUrl || store.androidApkUrl;
    if (link) window.open(link, "_blank", "noopener,noreferrer");
    else setShowSteps(true);
  };

  return {
    env,
    install,
    showSteps,
    closeSteps: () => setShowSteps(false),
    canInstall: Boolean(env && !env.isStandalone && !installed),
    dismissed,
    dismiss: () => {
      setDismissed(true);
      try {
        window.localStorage.setItem(DISMISSED_KEY, "1");
      } catch {
        // It is only hidden until the next visit then.
      }
    },
  };
}

export type InstallApp = ReturnType<typeof useInstallApp>;

export const InstallCard: React.FC<{ app: InstallApp; always?: boolean }> = ({ app, always = false }) => {
  if (!app.canInstall || (app.dismissed && !always)) return null;
  return (
    <section className="flex items-center gap-3 rounded-3xl border border-slate-200 bg-white p-3.5 print:hidden">
      <FestraMark className="h-10 w-10 shrink-0" />
      <div className="min-w-0 flex-1">
        <h2 className="text-base font-semibold leading-snug">Keep your pass on your phone</h2>
        <p className="text-sm text-slate-600">It opens without internet.</p>
      </div>
      <button
        type="button"
        onClick={() => void app.install()}
        className="h-11 shrink-0 rounded-2xl bg-amber-400 px-4 text-sm font-semibold hover:bg-amber-300"
      >
        Install
      </button>
      {!always && (
        <button
          type="button"
          onClick={app.dismiss}
          aria-label="Hide this"
          className="-ml-3 -mr-2.5 flex h-11 w-11 shrink-0 items-center justify-center text-slate-600"
        >
          <X className="h-4 w-4" />
        </button>
      )}
    </section>
  );
};

const Step: React.FC<{ n: number; children: React.ReactNode }> = ({ n, children }) => (
  <li className="flex gap-3 text-base">
    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-900 text-sm font-semibold text-white">
      {n}
    </span>
    <span className="pt-0.5">{children}</span>
  </li>
);

const Inline: React.FC<{ icon: typeof Share; children: React.ReactNode }> = ({ icon: Icon, children }) => (
  <strong className="inline-flex items-center gap-1 font-semibold">
    <Icon className="h-4 w-4" aria-hidden="true" />
    {children}
  </strong>
);

export const InstallSheet: React.FC<{ app: InstallApp; isSignedIn: boolean }> = ({ app, isSignedIn }) => {
  const [copied, setCopied] = useState(false);
  if (!app.showSteps || !app.env) return null;
  const { isIos, isInAppBrowser } = app.env;
  const browser = isIos ? "Safari" : "Chrome";
  return (
    <Sheet title="Install Feriapass" onClose={app.closeSteps}>
      <div className="space-y-5">
        {isInAppBrowser && (
          <div className="space-y-3">
            <Notice>
              This page is open inside another app. Open it in {browser} first, then follow the steps.
            </Notice>
            <button
              type="button"
              onClick={() =>
                void navigator.clipboard
                  ?.writeText(window.location.href)
                  .then(() => setCopied(true))
                  .catch(() => {})
              }
              className={`${pbtn.secondary} w-full`}
            >
              {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
              {copied ? "Link copied" : "Copy the link"}
            </button>
          </div>
        )}
        <ol className="space-y-4">
          {isIos ? (
            <>
              <Step n={1}>
                In Safari, tap <Inline icon={Share}>Share</Inline>.
              </Step>
              <Step n={2}>
                Tap <strong className="font-semibold">Add to Home Screen</strong>, then <strong className="font-semibold">Add</strong>.
              </Step>
              <Step n={3}>Open Feriapass from your home screen.</Step>
            </>
          ) : (
            <>
              <Step n={1}>
                Open the browser <Inline icon={MoreVertical}>menu</Inline>.
              </Step>
              <Step n={2}>
                Tap <strong className="font-semibold">Install app</strong> or <strong className="font-semibold">Add to Home screen</strong>.
              </Step>
            </>
          )}
        </ol>
        {isIos && !isSignedIn && (
          <Notice>
            On iPhone the installed app cannot see passes saved in Safari. Create a student account first, then log in once in the app.
          </Notice>
        )}
        <button type="button" onClick={app.closeSteps} className={`${pbtn.primary} w-full`}>
          Done
        </button>
      </div>
    </Sheet>
  );
};
