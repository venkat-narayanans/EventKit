"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogOut, Menu, X } from "lucide-react";
import { FestraWordmark } from "@/components/FestraMark";
import { btn } from "@/components/organizer/ui";
import { Notice } from "@/components/portal/ui";
import { DataTable } from "./DataTable";
import { adminHref, findMenu, MENU } from "./menu";
import { OverviewView } from "./OverviewView";
import { ReceiptView } from "./ReceiptView";
import { RecordView } from "./RecordView";
import { SettingsView } from "./SettingsView";
import type { AdminState } from "./useAdmin";

interface ShellProps {
  state: AdminState;
  onReload: () => Promise<void>;
  onSignOut: () => void;
  onNewPhone: () => void;
}

export const AdminShell: React.FC<ShellProps> = ({ state, onReload, onSignOut, onNewPhone }) => {
  const [area = "", rawId] = usePathname().replace(/^\/admin\/?/, "").split("/");
  const id = rawId ? decodeURIComponent(rawId) : "";
  const found = findMenu(area === "receipt" ? "payments" : area);
  const isAdmin = state.role === "platform_admin";
  const drawer = useRef<HTMLDialogElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const signedOut = useCallback(() => void onReload(), [onReload]);

  useEffect(() => {
    if (isOpen) drawer.current?.showModal();
    else drawer.current?.close();
  }, [isOpen]);

  const nav = (
    <nav aria-label="Admin pages" className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2.5 pb-4">
      <ul className="space-y-0.5">
        {MENU.filter((m) => isAdmin || !m.isAdminOnly).map((item) => {
          const isActive = found?.item === item;
          const Icon = item.icon;
          return (
            <li key={item.label}>
              <Link
                href={adminHref(item.tabs[0].path)}
                aria-current={isActive ? "page" : undefined}
                onClick={() => setIsOpen(false)}
                className={`group flex h-10 items-center gap-2.5 rounded-lg px-2.5 text-sm transition-colors md:h-9 ${
                  isActive ? "bg-slate-900 font-semibold text-white" : "text-slate-700 hover:bg-slate-100 hover:text-slate-900"
                }`}
              >
                <Icon className={`h-[17px] w-[17px] shrink-0 ${isActive ? "text-amber-400" : "text-slate-500 group-hover:text-blue-600"}`} strokeWidth={1.75} aria-hidden="true" />
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
  const account = (
    <div className="flex items-center gap-2 border-t border-slate-200 p-4">
      <div className="min-w-0 flex-1 text-sm">
        <p className="truncate font-semibold">{state.email}</p>
        <p className="text-xs text-slate-600">{isAdmin ? "Admin" : "Support"}</p>
      </div>
      <button type="button" onClick={onSignOut} aria-label="Sign out" title="Sign out" className={btn.icon}>
        <LogOut className="h-[17px] w-[17px]" strokeWidth={1.75} />
      </button>
    </div>
  );

  const body = () => {
    if (!found || (found.item.isAdminOnly && !isAdmin)) {
      return (
        <div className="space-y-4">
          <Notice>{found ? "Your role does not allow this page." : "This page does not exist."}</Notice>
          <Link href="/admin" className={btn.secondary}>To the overview</Link>
        </div>
      );
    }
    if (area === "receipt") return <ReceiptView id={id} />;
    if (id) return <RecordView key={`${area}/${id}`} area={area} id={id} onSignedOut={signedOut} />;
    if (area === "settings") {
      return <SettingsView ownEmail={state.email || ""} onSignedOut={onReload} onNewPhone={onNewPhone} recoveryCodesLeft={state.recoveryCodesLeft ?? 0} />;
    }
    if (!found.tab.table) return <OverviewView isAdmin={isAdmin} onSignedOut={signedOut} />;
    return (
      <DataTable key={found.tab.table} name={found.tab.table} onSignedOut={signedOut}>
        {found.item.tabs.length > 1 && (
          <nav aria-label={found.item.label} className="no-scrollbar flex max-w-full gap-1 overflow-x-auto rounded-xl bg-slate-200/70 p-1 sm:w-fit">
            {found.item.tabs.map((t) => (
              <Link
                key={t.path}
                href={adminHref(t.path)}
                aria-current={t === found.tab ? "page" : undefined}
                className={`flex min-h-9 shrink-0 items-center rounded-lg px-3.5 text-sm font-semibold ${
                  t === found.tab ? "bg-white text-slate-900 shadow-[0_1px_3px_rgb(19_33_38/0.18)]" : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {t.label}
              </Link>
            ))}
          </nav>
        )}
      </DataTable>
    );
  };

  return (
    <div className="workspace flex min-h-dvh bg-slate-100 print:bg-white">
      <a href="#admin-main" className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-white focus:px-4 focus:py-2">
        Skip the menu
      </a>
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col self-start border-r border-slate-200 bg-white md:flex print:hidden">
        <Link href="/admin" className="block px-5 pb-5 pt-5" aria-label="Admin overview"><FestraWordmark /></Link>
        {nav}
        {account}
      </aside>
      <dialog
        ref={drawer}
        onClose={() => setIsOpen(false)}
        onClick={(e) => e.target === drawer.current && setIsOpen(false)}
        aria-label="Menu"
        className="m-0 h-dvh max-h-none w-72 max-w-[85vw] bg-white backdrop:bg-slate-900/50"
      >
        <div className="flex h-full flex-col">
          <div className="flex items-center justify-between px-5 py-4">
            <FestraWordmark />
            <button type="button" onClick={() => setIsOpen(false)} aria-label="Close the menu" className={btn.icon}><X className="h-5 w-5" /></button>
          </div>
          {nav}
          {account}
        </div>
      </dialog>
      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-white px-4 py-2.5 md:hidden print:hidden">
          <FestraWordmark />
          <button type="button" onClick={() => setIsOpen(true)} aria-label="Open the menu" className="ws-press flex h-11 w-11 items-center justify-center rounded-lg hover:bg-slate-100">
            <Menu className="h-5 w-5" />
          </button>
        </header>
        <main id="admin-main" tabIndex={-1} className="mx-auto max-w-7xl px-4 py-6 outline-none sm:px-6 lg:px-8 lg:py-8">
          {body()}
        </main>
      </div>
    </div>
  );
};
