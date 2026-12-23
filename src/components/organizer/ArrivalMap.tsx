"use client";

import React, { useEffect, useState } from "react";

export interface ArrivalSquad {
  id: string;
  name: string;
  members: Array<{ id: string; present: boolean }>;
}

/** Past this many people, one square stands for a squad. */
const PEOPLE_LIMIT = 480;

/**
 * Everyone who registered, one square each, grouped by squad. A square fills when that person arrives.
 * The same facts are in the lists below it, so the map is a picture to assistive technology.
 */
export const ArrivalMap: React.FC<{ squads: ArrivalSquad[]; onOpen: (squadId: string) => void }> = ({ squads, onOpen }) => {
  const [over, setOver] = useState<string | null>(null);
  // The squares appear one after another the first time. Later arrivals show at once.
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(true), 1200);
    return () => window.clearTimeout(timer);
  }, []);

  const people = squads.reduce((sum, s) => sum + s.members.length, 0);
  const here = squads.reduce((sum, s) => sum + s.members.filter((m) => m.present).length, 0);
  const perPerson = people <= PEOPLE_LIMIT;
  const size = people <= 80 ? "h-6 w-6 rounded-md" : people <= 200 ? "h-4 w-4 rounded" : "h-3 w-3 rounded-[3px]";
  const pointed = squads.find((s) => s.id === over);
  const delay = (i: number) => ({ animationDelay: settled ? "0ms" : `${Math.min(700, i * 14)}ms` });
  let seat = 0;

  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <div
        role="img"
        aria-label={`${here} of ${people} people have arrived`}
        onPointerLeave={() => setOver(null)}
        className="-m-1 flex max-h-56 flex-wrap content-start overflow-y-auto"
      >
        {squads.map((squad) => (
          <div
            key={squad.id}
            onPointerEnter={() => setOver(squad.id)}
            onClick={() => onOpen(squad.id)}
            className={`flex cursor-pointer gap-1 rounded-lg p-1.5 transition-colors duration-100 ${over === squad.id ? "bg-slate-200/80" : ""}`}
          >
            {perPerson ? (
              squad.members.map((m) => (
                <span
                  key={m.id}
                  style={delay(seat++)}
                  className={`ws-seat ${size} ${m.present ? "is-in bg-emerald-500" : "bg-white shadow-[inset_0_0_0_1.5px_#84969a]"}`}
                />
              ))
            ) : (
              <span
                className="h-3.5 w-3.5 rounded-[3px] shadow-[inset_0_0_0_1.5px_#84969a]"
                style={{
                  background: `linear-gradient(to top, #43a35a ${
                    (100 * squad.members.filter((m) => m.present).length) / Math.max(1, squad.members.length)
                  }%, #fff 0)`,
                }}
              />
            )}
          </div>
        ))}
      </div>
      <p className="mt-auto pt-4 text-sm text-slate-600" aria-hidden="true">
        {pointed ? (
          <>
            <span className="font-semibold text-slate-900">{pointed.name}</span>, {pointed.members.filter((m) => m.present).length} of{" "}
            {pointed.members.length} here
          </>
        ) : perPerson ? (
          "Each square is a person, and it fills when they arrive. Choose one to open the squad."
        ) : (
          "Each square is a squad, and it fills as its members arrive. Choose one to open it."
        )}
      </p>
    </div>
  );
};
