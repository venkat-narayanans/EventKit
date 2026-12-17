"use client";

import React, { useEffect, useState } from "react";
import { useStore } from "@/lib/store";
import { CHECKPOINT_TYPE_LABELS } from "@/lib/checkpoints";
import type { CheckpointType } from "@/types";
import {
  CheckCircle2,
  Plus,
  QrCode,
  ShieldCheck,
  Trash2,
  Utensils,
  Gift,
  Cpu,
  MessageSquare,
  SlidersHorizontal,
} from "lucide-react";

const TYPE_ICONS: Record<CheckpointType, React.ReactNode> = {
  entry: <QrCode className="h-3.5 w-3.5 text-blue-600" />,
  meal: <Utensils className="h-3.5 w-3.5 text-emerald-600" />,
  swag: <Gift className="h-3.5 w-3.5 text-indigo-600" />,
  mentor: <MessageSquare className="h-3.5 w-3.5 text-amber-600" />,
  hardware: <Cpu className="h-3.5 w-3.5 text-slate-700" />,
  custom: <SlidersHorizontal className="h-3.5 w-3.5 text-slate-600" />,
};

export const CheckpointManagerPanel: React.FC<{
  eventId: string;
  canEdit: boolean;
}> = ({ eventId, canEdit }) => {
  const {
    checkpoints,
    checkpointScans,
    ensureDefaultCheckpointsForEvent,
    upsertCheckpoint,
    toggleCheckpointActive,
    deleteCheckpoint,
    setActiveSection,
    setSelectedEventId,
  } = useStore();

  useEffect(() => {
    ensureDefaultCheckpointsForEvent(eventId);
  }, [eventId, ensureDefaultCheckpointsForEvent]);

  const eventCheckpoints = checkpoints.filter((c) => c.eventId === eventId);
  const [name, setName] = useState("");
  const [type, setType] = useState<CheckpointType>("meal");
  const [maxScans, setMaxScans] = useState(1);

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    upsertCheckpoint({
      eventId,
      name: name.trim(),
      type,
      maxScansPerAttendee: Math.max(1, maxScans),
      isActive: true,
    });
    setName("");
  };

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
        <div>
          <h3 className="text-sm font-bold text-[#0B1120] flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-blue-700" />
            <span>Multi-Checkpoint QR Stations ({eventCheckpoints.length})</span>
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Track independent QR scans for Main Entry, Meals, Swag Kits, and Hardware Desks with duplicate-claim blocking.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setSelectedEventId(eventId);
            setActiveSection("scanner");
          }}
          className="inline-flex items-center gap-1.5 rounded-xl bg-blue-700 px-3.5 py-2 text-xs font-bold text-white hover:bg-blue-800 transition"
        >
          <QrCode className="h-3.5 w-3.5" />
          <span>Open Checkpoint Scanner</span>
        </button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {eventCheckpoints.map((cp) => {
          const scansCount = checkpointScans.filter((s) => s.checkpointId === cp.id).length;
          return (
            <div
              key={cp.id}
              className={`rounded-xl border p-3.5 flex flex-col justify-between gap-2.5 transition ${
                cp.isActive
                  ? "border-slate-200 bg-slate-50/60"
                  : "border-slate-200 bg-slate-100/70 opacity-75"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-[#0B1120]">
                    {TYPE_ICONS[cp.type]}
                    <span className="truncate">{cp.name}</span>
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    {CHECKPOINT_TYPE_LABELS[cp.type]} &middot; Max {cp.maxScansPerAttendee}x / squad
                  </div>
                </div>
                <span
                  className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                    cp.isActive
                      ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                      : "bg-slate-200 text-slate-600"
                  }`}
                >
                  {cp.isActive ? "Active" : "Paused"}
                </span>
              </div>

              <div className="flex items-center justify-between border-t border-slate-200/70 pt-2 text-xs">
                <span className="inline-flex items-center gap-1 font-semibold text-blue-700 tabular-nums">
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                  {scansCount} {scansCount === 1 ? "claim" : "claims"}
                </span>

                {canEdit && (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => toggleCheckpointActive(cp.id)}
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      {cp.isActive ? "Pause" : "Resume"}
                    </button>
                    {eventCheckpoints.length > 1 && (
                      <button
                        type="button"
                        onClick={() => deleteCheckpoint(cp.id)}
                        title="Delete checkpoint"
                        className="rounded-lg p-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {canEdit && (
        <form
          onSubmit={handleAdd}
          className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 pt-2 border-t border-slate-100 text-xs"
        >
          <input
            type="text"
            placeholder="Checkpoint name (e.g. Midnight Snacks, Day 2 Swag)"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="sm:col-span-5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
          />
          <select
            value={type}
            onChange={(e) => setType(e.target.value as CheckpointType)}
            className="sm:col-span-3 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-slate-800 focus:border-blue-600 focus:outline-none"
          >
            {Object.entries(CHECKPOINT_TYPE_LABELS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
          <div className="sm:col-span-2 flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2">
            <span className="text-slate-500 text-[11px] shrink-0">Max</span>
            <input
              type="number"
              min={1}
              max={10}
              value={maxScans}
              onChange={(e) => setMaxScans(Number(e.target.value))}
              className="w-full bg-transparent font-bold text-slate-900 text-center focus:outline-none"
            />
          </div>
          <button
            type="submit"
            className="sm:col-span-2 inline-flex items-center justify-center gap-1 rounded-xl bg-[#0B1120] px-3 py-2 font-bold text-white hover:bg-blue-700 transition"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Station</span>
          </button>
        </form>
      )}
    </div>
  );
};
