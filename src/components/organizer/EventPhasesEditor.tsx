"use client";

import React, { useState } from "react";
import { useStore, getEventPhases } from "@/lib/store";
import { Event, EventPhase } from "@/types";
import {
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  Pencil,
  Check,
  X,
} from "lucide-react";
import { Ask } from "./Ask";
import { btn } from "./ui";

interface EventPhasesEditorProps {
  event: Event;
}

export const EventPhasesEditor: React.FC<EventPhasesEditorProps> = ({ event }) => {
  const { setEventPhases } = useStore();
  const phases = getEventPhases(event);

  const [deleting, setDeleting] = useState<EventPhase | null>(null);
  const [isAdding, setIsAdding] = useState(false);
  const [editingPhaseId, setEditingPhaseId] = useState<string | null>(null);

  const [title, setTitle] = useState("");
  const [instructions, setInstructions] = useState("");
  const [deadline, setDeadline] = useState("");
  const [requireGithub, setRequireGithub] = useState(true);
  const [requireDemo, setRequireDemo] = useState(false);
  const [requireDeck, setRequireDeck] = useState(false);

  const resetForm = () => {
    setTitle("");
    setInstructions("");
    setDeadline("");
    setRequireGithub(true);
    setRequireDemo(false);
    setRequireDeck(false);
    setIsAdding(false);
    setEditingPhaseId(null);
  };

  const startEdit = (phase: EventPhase) => {
    setIsAdding(false);
    setEditingPhaseId(phase.id);
    setTitle(phase.title);
    setInstructions(phase.instructions);
    setDeadline(phase.deadline || "");
    setRequireGithub(phase.requireGithub ?? true);
    setRequireDemo(phase.requireDemo ?? false);
    setRequireDeck(phase.requireDeck ?? false);
  };

  const handleSavePhase = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !instructions.trim()) return;

    if (editingPhaseId) {
      const updated = phases.map((p) =>
        p.id === editingPhaseId
          ? {
              ...p,
              title: title.trim(),
              instructions: instructions.trim(),
              deadline: deadline.trim() || undefined,
              requireGithub,
              requireDemo,
              requireDeck,
            }
          : p
      );
      setEventPhases(event.id, updated);
    } else {
      const newPhase: EventPhase = {
        id: `phase-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        order: phases.length + 1,
        title: title.trim(),
        instructions: instructions.trim(),
        deadline: deadline.trim() || undefined,
        requireGithub,
        requireDemo,
        requireDeck,
      };
      setEventPhases(event.id, [...phases, newPhase]);
    }
    resetForm();
  };

  const handleMove = (idx: number, dir: -1 | 1) => {
    const targetIdx = idx + dir;
    if (targetIdx < 0 || targetIdx >= phases.length) return;
    const copy = [...phases];
    const [item] = copy.splice(idx, 1);
    copy.splice(targetIdx, 0, item);
    setEventPhases(event.id, copy);
  };

  const handleDelete = (phaseId: string) => {
    if (editingPhaseId === phaseId) resetForm();
    setEventPhases(
      event.id,
      phases.filter((p) => p.id !== phaseId)
    );
  };

  return (
    <div className="ws-panel p-4 sm:p-6 space-y-4">
      {deleting && (
        <Ask
          title={`Delete ${deleting.title}?`}
          text="Squads can no longer hand in work for this phase. Work they already sent stays under Submissions."
          button="Delete phase"
          run={async () => {
            handleDelete(deleting.id);
            return { ok: true };
          }}
          onClose={() => setDeleting(null)}
        />
      )}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
        <div>
          <h3 className="font-semibold tracking-tight text-xl text-slate-900">
            <span>Submission phases ({phases.length})</span>
          </h3>
          <p className="text-sm text-slate-600 mt-0.5">
            What squads hand in, and when.
          </p>
        </div>

        {!isAdding && !editingPhaseId && (
          <button
            type="button"
            onClick={() => {
              resetForm();
              setIsAdding(true);
            }}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-slate-700 transition shrink-0"
          >
            <Plus className="h-4 w-4" />
            <span>Add phase</span>
          </button>
        )}
      </div>

      {/* Add / Edit Phase Form */}
      {(isAdding || editingPhaseId) && (
        <form
          onSubmit={handleSavePhase}
          className="ws-open rounded-2xl border border-blue-200 bg-blue-50/40 p-4 sm:p-5 space-y-3 text-xs"
        >
          <div className="flex items-center justify-between">
            <h4 className="font-semibold tracking-tight text-base text-slate-900">
              {editingPhaseId ? "Edit phase" : `Phase ${phases.length + 1}`}
            </h4>
            <button
              type="button"
              onClick={resetForm}
              className="rounded-lg p-1 text-slate-500 hover:bg-white hover:text-slate-800"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="font-semibold text-slate-700 block">Name</label>
              <input
                type="text"
                required
                placeholder="e.g. Proposal"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-slate-900 placeholder:text-slate-500 focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div>
              <label className="font-semibold text-slate-700 block">
                Deadline (optional)
              </label>
              <input
                type="datetime-local"
                value={deadline}
                onChange={(e) => setDeadline(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="font-semibold text-slate-700 block">
              What squads should do
            </label>
            <textarea
              rows={3}
              required
              placeholder="e.g. Share your repository with a README that explains the problem."
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-slate-900 placeholder:text-slate-500 focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <span className="font-semibold text-slate-700 block">
              Links to ask for
            </span>
            <div className="flex flex-wrap gap-4 pt-1">
              <label className="inline-flex items-center gap-2 cursor-pointer text-slate-700 font-medium">
                <input
                  type="checkbox"
                  checked={requireGithub}
                  onChange={(e) => setRequireGithub(e.target.checked)}
                  className="h-4 w-4 rounded accent-blue-600"
                />
                <span>GitHub repository</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer text-slate-700 font-medium">
                <input
                  type="checkbox"
                  checked={requireDemo}
                  onChange={(e) => setRequireDemo(e.target.checked)}
                  className="h-4 w-4 rounded accent-blue-600"
                />
                <span>Live demo</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer text-slate-700 font-medium">
                <input
                  type="checkbox"
                  checked={requireDeck}
                  onChange={(e) => setRequireDeck(e.target.checked)}
                  className="h-4 w-4 rounded accent-blue-600"
                />
                <span>Slides or document</span>
              </label>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
            <button
              type="button"
              onClick={resetForm}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 font-semibold text-slate-600 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 font-semibold text-white hover:bg-slate-700 transition "
            >
              <Check className="h-3.5 w-3.5" />
              <span>{editingPhaseId ? "Save changes" : "Save phase"}</span>
            </button>
          </div>
        </form>
      )}

      {/* Existing Dynamic Phases List */}
      {phases.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50 p-6 text-center space-y-2">
          <p className="text-xs text-slate-600">
            Nothing to hand in yet.
          </p>
          {!isAdding && (
            <button
              type="button"
              onClick={() => setIsAdding(true)}
              className="text-xs font-semibold text-blue-600 hover:underline"
            >
              Add the first phase
            </button>
          )}
        </div>
      ) : (
        <ol className="divide-y divide-slate-200 border-y border-slate-200">
          {phases.map((phase, idx) => {
            const links = [
              phase.requireGithub && "GitHub repository",
              phase.requireDemo && "live demo",
              phase.requireDeck && "slides",
            ].filter(Boolean);
            return (
              <li key={phase.id} className="flex flex-col gap-3 py-5 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0 flex-1">
                  <h4 className="font-semibold text-slate-900">
                    {idx + 1}. {phase.title}
                  </h4>
                  <p className="mt-1 max-w-[65ch] whitespace-pre-line text-sm text-slate-700">{phase.instructions}</p>
                  <p className="mt-1.5 text-sm text-slate-600">
                    {phase.deadline
                      ? `Due ${new Date(phase.deadline).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}`
                      : "No deadline"}
                    {links.length > 0 && `. Asks for ${links.join(", ")}.`}
                  </p>
                </div>
                <div className="flex shrink-0 items-center">
                  <button type="button" onClick={() => handleMove(idx, -1)} disabled={idx === 0} title="Move up" aria-label={`Move ${phase.title} up`} className={btn.icon}>
                    <ArrowUp className="h-[18px] w-[18px]" strokeWidth={1.75} />
                  </button>
                  <button type="button" onClick={() => handleMove(idx, 1)} disabled={idx === phases.length - 1} title="Move down" aria-label={`Move ${phase.title} down`} className={btn.icon}>
                    <ArrowDown className="h-[18px] w-[18px]" strokeWidth={1.75} />
                  </button>
                  <button type="button" onClick={() => startEdit(phase)} title="Edit phase" aria-label={`Edit ${phase.title}`} className={btn.icon}>
                    <Pencil className="h-[18px] w-[18px]" strokeWidth={1.75} />
                  </button>
                  <button type="button" onClick={() => setDeleting(phase)} title="Delete phase" aria-label={`Delete ${phase.title}`} className={`${btn.icon} hover:bg-rose-50 hover:text-rose-700`}>
                    <Trash2 className="h-[18px] w-[18px]" strokeWidth={1.75} />
                  </button>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
};
