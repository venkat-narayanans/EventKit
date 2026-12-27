"use client";

import React, { useEffect, useState } from "react";
import { useStore } from "@/lib/store";
import { CHECKPOINT_TYPE_LABELS } from "@/lib/checkpoints";
import type { CheckpointType, EventCheckpoint } from "@/types";
import { DoorOpen, Gift, Trash2, Utensils, Wrench } from "lucide-react";
import { Ask } from "./Ask";
import { btn, Count, field, Switch } from "./ui";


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
  } = useStore();

  useEffect(() => {
    ensureDefaultCheckpointsForEvent(eventId);
  }, [eventId, ensureDefaultCheckpointsForEvent]);

  const eventCheckpoints = checkpoints.filter((c) => c.eventId === eventId);
  const [deleting, setDeleting] = useState<EventCheckpoint | null>(null);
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
    <div className="space-y-6">
      {deleting && (
        <Ask
          title={`Delete ${deleting.name}?`}
          text="Volunteers can no longer scan passes at this point, and its count disappears. To stop only for now, switch it off instead."
          button="Delete point"
          run={async () => {
            deleteCheckpoint(deleting.id);
            return { ok: true };
          }}
          onClose={() => setDeleting(null)}
        />
      )}
      <p className="max-w-[60ch] text-sm text-slate-600">
        Each point keeps its own count, so a squad can collect lunch once and a swag kit once.
      </p>
      <ul className="ws-panel divide-y divide-slate-200 overflow-hidden">
        {eventCheckpoints.map((cp) => {
          const scansCount = checkpointScans.filter((s) => s.checkpointId === cp.id).length;
          const Icon = { entry: DoorOpen, meal: Utensils, swag: Gift }[cp.type as string] ?? Wrench;
          return (
            <li key={cp.id} className="flex items-center gap-3 px-4 py-3 text-sm sm:gap-4 sm:px-5">
              <span
                aria-hidden="true"
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-colors duration-200 ${
                  cp.isActive ? "bg-amber-200 text-amber-900" : "bg-slate-200 text-slate-600"
                }`}
              >
                <Icon className="h-5 w-5" strokeWidth={1.75} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold text-slate-900">
                  {cp.name}
                  {!cp.isActive && <span className="font-normal text-slate-600"> (paused)</span>}
                </p>
                <p className="text-slate-600">
                  {CHECKPOINT_TYPE_LABELS[cp.type]},{" "}
                  {cp.maxScansPerAttendee === 1 ? "once per squad" : `${cp.maxScansPerAttendee} times per squad`}
                </p>
              </div>
              <span className="shrink-0 tabular-nums text-slate-700">
                <Count id={`scans/${cp.id}`} value={scansCount} /> {scansCount === 1 ? "scan" : "scans"}
              </span>
              {canEdit && (
                <div className="flex shrink-0 items-center">
                  <Switch on={cp.isActive} label={`${cp.name} is open for scanning`} onChange={() => toggleCheckpointActive(cp.id)} />
                  {eventCheckpoints.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setDeleting(cp)}
                      aria-label={`Delete ${cp.name}`}
                      title="Delete"
                      className={`${btn.icon} hover:bg-rose-50 hover:text-rose-700`}
                    >
                      <Trash2 className="h-[18px] w-[18px]" strokeWidth={1.75} />
                    </button>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {canEdit && (
        <form onSubmit={handleAdd} className="ws-panel p-5 grid gap-3 sm:grid-cols-[minmax(0,1fr)_12rem_8rem_auto] sm:items-end">
          <label className="text-sm text-slate-600">
            Add a point
            <input
              type="text"
              placeholder="Midnight snacks"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className={`${field} mt-1.5`}
            />
          </label>
          <label className="text-sm text-slate-600">
            Type
            <select value={type} onChange={(e) => setType(e.target.value as CheckpointType)} className={`${field} mt-1.5`}>
              {Object.entries(CHECKPOINT_TYPE_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm text-slate-600">
            Times each
            <input
              type="number"
              min={1}
              max={10}
              value={maxScans}
              onChange={(e) => setMaxScans(Number(e.target.value))}
              className={`${field} mt-1.5`}
            />
          </label>
          <button type="submit" className={btn.secondary}>
            Add
          </button>
        </form>
      )}
    </div>
  );
};
