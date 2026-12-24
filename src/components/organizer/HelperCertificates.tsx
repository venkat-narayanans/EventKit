"use client";

import React, { useMemo, useState } from "react";
import { Notice } from "@/components/portal/ui";
import { Sheet } from "@/components/portal/Sheet";
import { HELPER_ROLES } from "@/lib/certificate";
import { useStore } from "@/lib/store";
import { btn, field } from "./ui";

type Helper = keyof typeof HELPER_ROLES;

/** Certificates for judges, mentors and volunteers. Known names are filled in. */
export const HelperCertificates: React.FC<{ eventId: string; onClose: () => void; onDone: (count: number) => void }> = ({ eventId, onClose, onDone }) => {
  const { judgeAssignments, judgeScores, mentorTickets, volunteers, generateHelperCertificates } = useStore();
  const known = useMemo(() => {
    const people: Record<Helper, Map<string, string>> = { judge: new Map(), mentor: new Map(), volunteer: new Map() };
    const add = (type: Helper, name?: string, email?: string) => {
      const key = name?.trim().toLowerCase();
      if (key && (!people[type].has(key) || email)) people[type].set(key, [name!.trim(), email].filter(Boolean).join(", "));
    };
    judgeScores.filter((s) => s.eventId === eventId).forEach((s) => add("judge", s.judgeName));
    judgeAssignments.filter((a) => a.eventId === eventId).forEach((a) => add("judge", a.judgeName, a.judgeEmail));
    mentorTickets.filter((t) => t.eventId === eventId).forEach((t) => add("mentor", t.claimedByMentorName));
    volunteers
      .filter((v) => !v.assignedEventIds?.length || v.assignedEventIds.includes(eventId))
      .forEach((v) => add(v.volunteerRole === "judging_panel" ? "judge" : v.volunteerRole === "mentor_desk" ? "mentor" : "volunteer", v.name, v.email));
    const lines = (type: Helper) => Array.from(people[type].values()).join("\n");
    return { judge: lines("judge"), mentor: lines("mentor"), volunteer: lines("volunteer") };
  }, [eventId, judgeAssignments, judgeScores, mentorTickets, volunteers]);
  const [type, setType] = useState<Helper>("judge");
  const [text, setText] = useState(known);
  const count = new Set(text[type].split("\n").map((l) => l.split(",")[0].trim().toLowerCase()).filter(Boolean)).size;

  return (
    <Sheet title="Judges, mentors and volunteers" onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onDone(generateHelperCertificates(eventId, type, text[type]).length);
        }}
        className="space-y-4"
      >
        <label className="block text-sm font-semibold text-slate-800">
          For
          <select value={type} onChange={(e) => setType(e.target.value as Helper)} className={`${field} mt-1.5`}>
            {Object.entries(HELPER_ROLES).map(([id, label]) => <option key={id} value={id}>{label}s</option>)}
          </select>
        </label>
        <label className="block text-sm font-semibold text-slate-800">
          One person on each line: name, email
          <textarea
            rows={7}
            value={text[type]}
            maxLength={20000}
            onChange={(e) => setText({ ...text, [type]: e.target.value })}
            className="ws-field mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal"
          />
        </label>
        <Notice>They use your present design, with the title &ldquo;Certificate of Appreciation&rdquo;. Making them again replaces the earlier ones for the same role.</Notice>
        <button type="submit" disabled={count === 0} className={`${btn.primary} w-full`}>
          {count === 0 ? "Add a name first" : `Make ${count} ${count === 1 ? "certificate" : "certificates"}`}
        </button>
      </form>
    </Sheet>
  );
};
