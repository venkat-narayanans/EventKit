"use client";

import React, { useState } from "react";
import { Notice } from "@/components/portal/ui";
import { AUDIENCE_LABELS } from "@/lib/audiences";
import { askServer, getOrganizerEvents, useStore } from "@/lib/store";
import type { MessageAudience } from "@/types";
import { Ask } from "./Ask";
import { EmptyWorkspaceState } from "./EmptyWorkspaceState";
import { btn, field, PageHeader } from "./ui";

const label = "block text-sm font-semibold text-slate-800";
const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const EMPTY = { audience: "everyone" as MessageAudience, subject: "", body: "", sendAt: "" };

/** Emails to everyone in an event, or to a group. */
export const MessagesPage: React.FC = () => {
  const { events, currentUser, selectedEventId, messages, emailsOn } = useStore();
  const myEvents = getOrganizerEvents(events, currentUser);
  const event = myEvents.find((e) => e.id === selectedEventId) || myEvents[0];
  const [form, setForm] = useState(EMPTY);
  const [asking, setAsking] = useState<Omit<React.ComponentProps<typeof Ask>, "onClose"> | null>(null);
  const [notice, setNotice] = useState<{ tone: "good" | "bad"; text: string } | null>(null);
  if (!event) return <EmptyWorkspaceState title="No event yet" description="Create an event first, then write to the people who registered." />;

  const own = messages.filter((m) => m.eventId === event.id);
  const set = (part: Partial<typeof EMPTY>) => setForm({ ...form, ...part });
  const isReady = Boolean(form.subject.trim() && form.body.trim());
  const message = { eventId: event.id, ...form, sendAt: form.sendAt ? new Date(form.sendAt).toISOString() : undefined };

  return (
    <div className="space-y-8">
      {asking && <Ask {...asking} onClose={() => setAsking(null)} />}
      <PageHeader title="Messages" text={`Emails to the people of ${event.title}.`} />
      {!emailsOn && <Notice>Emails are not switched on for this site yet, so nothing can be sent. Alerts inside the app work: open Sponsors and alerts.</Notice>}

      <div className="grid gap-6 lg:grid-cols-2">
        <form
          className="ws-panel space-y-4 self-start p-5"
          onSubmit={(e) => {
            e.preventDefault();
            setNotice(null);
            setAsking({
              title: form.sendAt ? "Schedule this message?" : "Send this message now?",
              text: `"${form.subject.trim()}" goes by email to: ${AUDIENCE_LABELS[form.audience].toLowerCase()}.${form.sendAt ? ` It leaves on ${when(message.sendAt!)}, or up to an hour later. Who is in the group is worked out at that time.` : " An email cannot be called back."}`,
              button: form.sendAt ? "Schedule" : "Send now",
              run: async () => {
                const answer = await askServer({ action: "sendMessage", message });
                if (answer.ok) {
                  setForm(EMPTY);
                  setNotice({ tone: "good", text: form.sendAt ? "Scheduled." : `On its way to ${answer.people} ${answer.people === 1 ? "person" : "people"}.` });
                }
                return answer;
              },
            });
          }}
        >
          <h2 className="text-lg font-semibold">New message</h2>
          <label className={label}>
            To
            <select value={form.audience} onChange={(e) => set({ audience: e.target.value as MessageAudience })} className={`${field} mt-1.5`}>
              {Object.entries(AUDIENCE_LABELS).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select>
          </label>
          <label className={label}>
            Subject
            <input required maxLength={150} value={form.subject} onChange={(e) => set({ subject: e.target.value })} className={`${field} mt-1.5`} />
          </label>
          <label className={label}>
            Message
            <textarea required rows={8} maxLength={5000} value={form.body} onChange={(e) => set({ body: e.target.value })} className="ws-field mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal" />
          </label>
          <label className={label}>
            Send at (empty means now)
            <input type="datetime-local" value={form.sendAt} onChange={(e) => set({ sendAt: e.target.value })} className={`${field} mt-1.5`} />
          </label>
          {notice && <Notice tone={notice.tone}>{notice.text}</Notice>}
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={!emailsOn || !isReady} className={btn.brand}>{form.sendAt ? "Schedule" : "Send"}</button>
            <button
              type="button"
              disabled={!emailsOn || !isReady}
              className={btn.secondary}
              onClick={() =>
                void askServer({ action: "testMessage", message }).then((answer) =>
                  setNotice(answer.ok ? { tone: "good", text: `A test is on its way to ${answer.to}.` } : { tone: "bad", text: answer.error || "" })
                )
              }
            >
              Send me a test
            </button>
          </div>
        </form>

        <section aria-label="Preview" className="self-start">
          <h2 className="mb-3 text-lg font-semibold">Preview</h2>
          <div className="ws-panel p-6">
            <p className="border-b border-slate-200 pb-3 font-semibold [overflow-wrap:anywhere]">{form.subject || "Subject"}</p>
            <p className="min-h-32 whitespace-pre-line pt-4 text-sm leading-relaxed [overflow-wrap:anywhere]">{form.body || "Your message appears here."}</p>
          </div>
        </section>
      </div>

      <section>
        <h2 className="text-lg font-semibold">Sent and scheduled</h2>
        {own.length === 0 ? (
          <p className="mt-2 text-sm text-slate-600">Nothing yet.</p>
        ) : (
          <ul className="ws-panel mt-3 divide-y divide-slate-200 overflow-hidden">
            {own.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 text-sm">
                <div className="min-w-0">
                  <p className="font-semibold [overflow-wrap:anywhere]">{m.subject}</p>
                  <p className="text-slate-600">
                    {AUDIENCE_LABELS[m.audience]}, {m.status === "cancelled" ? "cancelled" : when(m.sendAt)}
                  </p>
                  {m.status === "sent" && (
                    <p className="tabular-nums text-slate-600">
                      {m.counts.sent} delivered to the email service
                      {m.counts.waiting > 0 && `, ${m.counts.waiting} on the way`}
                      {m.counts.held > 0 && `, ${m.counts.held} held because emails are off`}
                      {m.counts.failed > 0 && <span className="font-semibold text-rose-700">, {m.counts.failed} failed</span>}
                    </p>
                  )}
                </div>
                {m.status === "scheduled" && (
                  <button
                    type="button"
                    className={btn.secondary}
                    onClick={() => setAsking({
                      title: "Cancel this message?",
                      text: `"${m.subject}" is not sent.`,
                      button: "Cancel message",
                      run: () => askServer({ action: "cancelMessage", messageId: m.id }),
                    })}
                  >
                    Cancel
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
};
