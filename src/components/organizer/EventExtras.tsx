"use client";

import React, { useState } from "react";
import { ImagePlus, Plus, X } from "lucide-react";
import { EVENT_STAGES } from "@/lib/eventStage";
import type { Event, EventFaq, EventScheduleItem, EventStage, EventTrack, RegistrationQuestion } from "@/types";
import { btn, field } from "./ui";

/** The parts of an event that not every organiser needs. */
export interface EventExtrasValue {
  stage: EventStage;
  bannerUrl?: string;
  onlineLink: string;
  tracks: EventTrack[];
  faq: EventFaq[];
  schedule: EventScheduleItem[];
  questions: RegistrationQuestion[];
  needsApproval: boolean;
  hasWaitlist: boolean;
}

export const extrasOf = (event?: Event | null): EventExtrasValue => ({
  stage: event?.stage || "registration_open",
  bannerUrl: event?.bannerUrl,
  onlineLink: event?.onlineLink || "",
  tracks: event?.tracks || [],
  faq: event?.faq || [],
  schedule: event?.schedule || [],
  questions: event?.questions || [],
  needsApproval: Boolean(event?.needsApproval),
  hasWaitlist: Boolean(event?.hasWaitlist),
});

const MAX_COVER = 160_000;

/** Makes a photo small enough to load fast on a phone. Null when it is not a picture. */
async function readCover(file: File): Promise<string | null> {
  const url = URL.createObjectURL(file);
  try {
    const picture = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = url;
    });
    for (const [width, quality] of [[1200, 0.8], [1200, 0.6], [900, 0.6], [700, 0.5]]) {
      const canvas = document.createElement("canvas");
      const scale = Math.min(1, width / picture.width);
      canvas.width = Math.round(picture.width * scale);
      canvas.height = Math.round(picture.height * scale);
      const ctx = canvas.getContext("2d");
      if (!ctx) return null;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(picture, 0, 0, canvas.width, canvas.height);
      const data = canvas.toDataURL("image/jpeg", quality);
      if (data.length < MAX_COVER) return data;
    }
    return null;
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

const box = "rounded-2xl border border-slate-200 bg-slate-50 p-4";
const small = "block text-sm font-semibold text-slate-800";

interface ListProps<T> {
  title: string;
  note: string;
  add: string;
  items: T[];
  max: number;
  empty: () => T;
  onChange: (items: T[]) => void;
  row: (item: T, change: (part: Partial<T>) => void, index: number) => React.ReactNode;
}

function EditableList<T>({ title, note, add, items, max, empty, onChange, row }: ListProps<T>) {
  return (
    <details className={box} open={items.length > 0 || undefined}>
      <summary className="cursor-pointer text-base font-semibold text-slate-900">
        {title}
        {items.length > 0 && <span className="font-normal text-slate-600"> ({items.length})</span>}
      </summary>
      <p className="mt-1 text-sm text-slate-600">{note}</p>
      <ul className="mt-3 space-y-3">
        {items.map((item, i) => (
          <li key={i} className="flex items-start gap-2 rounded-xl border border-slate-200 bg-white p-3">
            <div className="min-w-0 flex-1 space-y-2">
              {row(item, (part) => onChange(items.map((x, j) => (j === i ? { ...x, ...part } : x))), i)}
            </div>
            <button type="button" aria-label={`Remove ${title.toLowerCase()} ${i + 1}`} onClick={() => onChange(items.filter((_, j) => j !== i))} className={btn.icon}>
              <X className="h-4 w-4" />
            </button>
          </li>
        ))}
      </ul>
      {items.length < max && (
        <button type="button" onClick={() => onChange([...items, empty()])} className={`${btn.secondary} mt-3`}>
          <Plus className="h-4 w-4" />
          {add}
        </button>
      )}
    </details>
  );
}

const newKey = (prefix: string) => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export const EventExtras: React.FC<{ value: EventExtrasValue; startDate: string; onChange: (value: EventExtrasValue) => void }> = ({ value, startDate, onChange }) => {
  const [coverError, setCoverError] = useState("");
  const set = (part: Partial<EventExtrasValue>) => onChange({ ...value, ...part });
  const zone = Intl.DateTimeFormat("en-IN", { timeZoneName: "long" }).formatToParts(new Date()).find((p) => p.type === "timeZoneName")?.value;

  return (
    <div className="space-y-4 text-sm">
      {zone && <p className="text-sm text-slate-600">All times are in {zone}.</p>}

      <label className={small}>
        Stage
        <select value={value.stage} onChange={(e) => set({ stage: e.target.value as EventStage })} className={`${field} mt-1`}>
          {Object.entries(EVENT_STAGES).map(([id, s]) => <option key={id} value={id}>{s.label}</option>)}
        </select>
        <span className="mt-1 block font-normal text-slate-600">{EVENT_STAGES[value.stage].note}</span>
      </label>

      <label className={small}>
        Online link (optional)
        <input type="url" value={value.onlineLink} placeholder="https://meet.google.com/" onChange={(e) => set({ onlineLink: e.target.value })} className={`${field} mt-1`} />
        <span className="mt-1 block font-normal text-slate-600">Only registered squads see it.</span>
      </label>

      <div className={box}>
        <p className="text-base font-semibold text-slate-900">Cover picture</p>
        {value.bannerUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={value.bannerUrl} alt="The present cover" className="mt-3 aspect-[5/2] w-full rounded-xl object-cover" />
        )}
        <div className="mt-3 flex flex-wrap gap-2">
          <label className={`${btn.secondary} cursor-pointer focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-blue-600`}>
            <ImagePlus className="h-4 w-4" />
            {value.bannerUrl ? "Choose another" : "Choose a picture"}
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="sr-only"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file) return;
                void readCover(file).then((cover) => {
                  setCoverError(cover ? "" : "This picture could not be used. Try a JPG or PNG.");
                  if (cover) set({ bannerUrl: cover });
                });
              }}
            />
          </label>
          {value.bannerUrl && <button type="button" onClick={() => set({ bannerUrl: undefined })} className={btn.quiet}>Remove</button>}
        </div>
        {coverError && <p role="alert" className="mt-2 text-sm text-rose-700">{coverError}</p>}
      </div>

      <fieldset className={`${box} space-y-3`}>
        <legend className="sr-only">Who gets a place</legend>
        <p className="text-base font-semibold text-slate-900">Who gets a place</p>
        <label className="flex items-start gap-3">
          <input type="checkbox" checked={value.needsApproval} onChange={(e) => set({ needsApproval: e.target.checked })} className="mt-1 h-4 w-4 accent-blue-600" />
          <span><span className="font-semibold">I approve every squad</span><span className="block text-slate-600">Squads wait until you say yes. They pay only after that.</span></span>
        </label>
        <label className="flex items-start gap-3">
          <input type="checkbox" checked={value.hasWaitlist} onChange={(e) => set({ hasWaitlist: e.target.checked })} className="mt-1 h-4 w-4 accent-blue-600" />
          <span><span className="font-semibold">Keep a waitlist</span><span className="block text-slate-600">When the event is full, more squads can wait for a free place.</span></span>
        </label>
      </fieldset>

      <EditableList
        title="Tracks" note="Themes that squads can choose from." add="Add a track" max={20}
        items={value.tracks} empty={() => ({ id: newKey("track"), name: "" })} onChange={(tracks) => set({ tracks })}
        row={(t, change, i) => <input aria-label={`Track ${i + 1}`} value={t.name} placeholder="Health" maxLength={80} onChange={(e) => change({ name: e.target.value })} className={field} />}
      />

      <EditableList
        title="Schedule" note="What happens when." add="Add a point" max={60}
        items={value.schedule} empty={(): EventScheduleItem => ({ at: value.schedule[value.schedule.length - 1]?.at || startDate, title: "" })} onChange={(schedule) => set({ schedule })}
        row={(s, change, i) => (
          <div className="grid gap-2 sm:grid-cols-[13rem_1fr]">
            <input type="datetime-local" aria-label={`Time ${i + 1}`} value={s.at.slice(0, 16)} onChange={(e) => change({ at: e.target.value })} className={field} />
            <input aria-label={`What happens ${i + 1}`} value={s.title} placeholder="Opening talk" maxLength={120} onChange={(e) => change({ title: e.target.value })} className={field} />
            <input aria-label={`Place ${i + 1}`} value={s.place || ""} placeholder="Place (optional)" maxLength={120} onChange={(e) => change({ place: e.target.value })} className={`${field} sm:col-span-2`} />
          </div>
        )}
      />

      <EditableList
        title="Questions and answers" note="Shown on the event page." add="Add a question" max={30}
        items={value.faq} empty={() => ({ question: "", answer: "" })} onChange={(faq) => set({ faq })}
        row={(f, change, i) => (
          <>
            <input aria-label={`Question ${i + 1}`} value={f.question} placeholder="Is there food?" maxLength={200} onChange={(e) => change({ question: e.target.value })} className={field} />
            <textarea aria-label={`Answer ${i + 1}`} value={f.answer} rows={2} maxLength={1000} placeholder="Yes, lunch and dinner on both days." onChange={(e) => change({ answer: e.target.value })} className="ws-field w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm" />
          </>
        )}
      />

      <EditableList
        title="Ask when registering" note="Ask only what you need, such as T-shirt size." add="Add a question" max={12}
        items={value.questions} empty={(): RegistrationQuestion => ({ id: newKey("q"), label: "", kind: "text" })} onChange={(questions) => set({ questions })}
        row={(q, change, i) => (
          <>
            <input aria-label={`Question to ask ${i + 1}`} value={q.label} placeholder="T-shirt size" maxLength={200} onChange={(e) => change({ label: e.target.value })} className={field} />
            <div className="flex flex-wrap items-center gap-3">
              <select aria-label={`Kind of answer ${i + 1}`} value={q.kind} onChange={(e) => change({ kind: e.target.value as RegistrationQuestion["kind"] })} className={`${field} !w-auto`}>
                <option value="text">Typed answer</option>
                <option value="choice">Choose one</option>
                <option value="yes_no">Yes or no</option>
              </select>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={Boolean(q.required)} onChange={(e) => change({ required: e.target.checked })} className="h-4 w-4 accent-blue-600" />
                Must be answered
              </label>
            </div>
            {q.kind === "choice" && (
              <textarea
                aria-label={`Choices ${i + 1}, one on each line`} rows={3} placeholder={"One choice on each line\nS\nM\nL"}
                value={(q.options || []).join("\n")} onChange={(e) => change({ options: e.target.value.split("\n") })}
                className="ws-field w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              />
            )}
          </>
        )}
      />
    </div>
  );
};
