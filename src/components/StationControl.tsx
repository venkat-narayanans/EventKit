"use client";

import React, { useEffect, useState } from "react";
import { Lock, LockOpen } from "lucide-react";
import { useStore } from "@/lib/store";
import { pushAppUrl } from "@/lib/navigation";
import type { StationRole } from "@/types";
import {
  hashStationPin,
  loadLocalStationState,
  saveLocalStationState,
  STATION_MODES,
  verifyStationPin,
  type LocalDeviceStationState,
} from "@/lib/stationMode";

export function useStation() {
  const [station, setStation] = useState<LocalDeviceStationState>({ role: "all", locked: false });
  useEffect(() => {
    const sync = () => setStation(loadLocalStationState());
    sync();
    window.addEventListener("storage", sync);
    window.addEventListener("festra-station-change", sync);
    return () => {
      window.removeEventListener("storage", sync);
      window.removeEventListener("festra-station-change", sync);
    };
  }, []);
  return station;
}

/** Limits this device to one kind of page, and can hold it there with a PIN. */
export const StationControl: React.FC = () => {
  const { activeSection, setActiveSection, selectedEventId } = useStore();
  const station = useStation();
  const [asking, setAsking] = useState(false);
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);

  const change = (role: StationRole) => {
    if (station.locked) return;
    saveLocalStationState({ role, locked: false });
    const meta = STATION_MODES[role];
    const section = meta.allowedSections.includes(activeSection) ? activeSection : meta.defaultSection;
    setActiveSection(section);
    pushAppUrl({
      view: "dashboard",
      section,
      eventId: section === "events" ? undefined : selectedEventId || undefined,
    });
  };

  const close = () => {
    setAsking(false);
    setPin("");
    setError(null);
  };

  const confirm = (e: React.FormEvent) => {
    e.preventDefault();
    if (station.locked) {
      if (!verifyStationPin(pin, station.pinHash)) {
        setError("That PIN is not right.");
        return;
      }
      saveLocalStationState({ role: station.role, locked: false });
    } else {
      if (pin.trim().length < 4) {
        setError("Use at least 4 characters.");
        return;
      }
      saveLocalStationState({ role: station.role, locked: true, pinHash: hashStationPin(pin) });
    }
    close();
  };

  return (
    <div>
      <label htmlFor="station-role" className="text-xs text-slate-600">
        This device shows
      </label>
      <div className="mt-1 flex gap-1.5">
        <select
          id="station-role"
          value={station.role}
          disabled={station.locked}
          onChange={(e) => change(e.target.value as StationRole)}
          className="h-9 min-w-0 flex-1 rounded-lg border border-slate-300 bg-white pl-2.5 text-sm text-slate-900 disabled:bg-slate-100"
        >
          {(Object.keys(STATION_MODES) as StationRole[]).map((role) => (
            <option key={role} value={role}>
              {STATION_MODES[role].shortLabel}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => (asking ? close() : setAsking(true))}
          aria-expanded={asking}
          aria-label={station.locked ? "Unlock this device" : "Lock this device with a PIN"}
          title={station.locked ? "Unlock this device" : "Lock this device with a PIN"}
          className="ws-press flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-600 hover:border-slate-400 hover:text-slate-900"
        >
          {station.locked ? <Lock className="h-4 w-4" /> : <LockOpen className="h-4 w-4" />}
        </button>
      </div>
      {asking && (
        <form onSubmit={confirm} className="mt-2">
          <label htmlFor="station-pin-input" className="text-xs text-slate-600">
            {station.locked ? "Enter the PIN to unlock" : "Choose a PIN. Only this device is locked."}
          </label>
          <div className="mt-1 flex gap-1.5">
            <input
              id="station-pin-input"
              type="password"
              autoFocus
              autoComplete="off"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              className="h-9 min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2 text-sm"
            />
            <button type="submit" className="h-9 rounded-lg bg-slate-900 px-3 text-sm font-semibold text-white hover:bg-slate-700">
              {station.locked ? "Unlock" : "Lock"}
            </button>
          </div>
          {error && <p role="alert" className="mt-1 text-xs text-rose-700">{error}</p>}
        </form>
      )}
    </div>
  );
};
