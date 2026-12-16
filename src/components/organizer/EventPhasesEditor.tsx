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
  ListChecks,
  Clock,
} from "lucide-react";

interface EventPhasesEditorProps {
  event: Event;
}

export const EventPhasesEditor: React.FC<EventPhasesEditorProps> = ({ event }) => {
  const { setEventPhases } = useStore();
  const phases = getEventPhases(event);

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
    <div className="rounded-2xl border border-blue-100 bg-white p-4 sm:p-6 space-y-4 shadow-sm">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
        <div>
          <h3 className="font-extrabold tracking-tight text-xl text-blue-950 uppercase tracking-wide flex items-center gap-2">
            <ListChecks className="h-4 w-4 text-blue-600" />
            <span>Submission Phases &amp; Instructions ({phases.length})</span>
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Define custom rounds for &ldquo;{event.title}&rdquo; and specify what participants must complete and submit in each phase.
          </p>
        </div>

        {!isAdding && !editingPhaseId && (
          <button
            type="button"
            onClick={() => {
              resetForm();
              setIsAdding(true);
            }}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs sm:text-sm font-bold text-white hover:bg-blue-700 transition shadow-sm shrink-0"
          >
            <Plus className="h-4 w-4" />
            <span>Add Phase</span>
          </button>
        )}
      </div>

      {/* Add / Edit Phase Form */}
      {(isAdding || editingPhaseId) && (
        <form
          onSubmit={handleSavePhase}
          className="rounded-2xl border border-blue-200 bg-blue-50/40 p-4 sm:p-5 space-y-3 text-xs"
        >
          <div className="flex items-center justify-between">
            <h4 className="font-extrabold tracking-tight text-base text-blue-950 uppercase tracking-wide">
              {editingPhaseId ? "Edit Phase" : `Configure Phase ${phases.length + 1}`}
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
              <label className="font-semibold text-slate-700 block">Phase Title</label>
              <input
                type="text"
                required
                placeholder="e.g. Round 1: Proposal & Architecture"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div>
              <label className="font-semibold text-slate-700 block">
                Submission Deadline (Optional)
              </label>
              <input
                type="datetime-local"
                value={deadline}
                onChange={(e) => setDeadline(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="font-semibold text-slate-700 block">
              What Should Participants Do &amp; Submit in This Phase?
            </label>
            <textarea
              rows={3}
              required
              placeholder="e.g. Submit your public GitHub repository with initial README, problem formulation, and system architecture diagram link."
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <span className="font-semibold text-slate-700 block">
              Required / Accepted Link Fields for Participants
            </span>
            <div className="flex flex-wrap gap-4 pt-1">
              <label className="inline-flex items-center gap-2 cursor-pointer text-slate-700 font-medium">
                <input
                  type="checkbox"
                  checked={requireGithub}
                  onChange={(e) => setRequireGithub(e.target.checked)}
                  className="h-4 w-4 rounded accent-blue-600"
                />
                <span>Code / GitHub Repository Link</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer text-slate-700 font-medium">
                <input
                  type="checkbox"
                  checked={requireDemo}
                  onChange={(e) => setRequireDemo(e.target.checked)}
                  className="h-4 w-4 rounded accent-blue-600"
                />
                <span>Live Demo / App Link</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer text-slate-700 font-medium">
                <input
                  type="checkbox"
                  checked={requireDeck}
                  onChange={(e) => setRequireDeck(e.target.checked)}
                  className="h-4 w-4 rounded accent-blue-600"
                />
                <span>Pitch Deck / Doc / Drive Link</span>
              </label>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-blue-100">
            <button
              type="button"
              onClick={resetForm}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 font-semibold text-slate-600 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 font-bold text-white hover:bg-blue-700 transition shadow-sm"
            >
              <Check className="h-3.5 w-3.5" />
              <span>{editingPhaseId ? "Update Phase" : "Save Phase"}</span>
            </button>
          </div>
        </form>
      )}

      {/* Existing Dynamic Phases List */}
      {phases.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50 p-6 text-center space-y-2">
          <p className="text-xs text-slate-600">
            No submission phases have been created for this event yet.
          </p>
          {!isAdding && (
            <button
              type="button"
              onClick={() => setIsAdding(true)}
              className="text-xs font-bold text-blue-600 hover:underline"
            >
              + Create Phase 1 and define participant instructions
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-2.5">
          {phases.map((phase, idx) => (
            <div
              key={phase.id}
              className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3"
            >
              <div className="space-y-1.5 min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-blue-600 text-white px-2.5 py-0.5 text-[11px] font-bold">
                    Phase {idx + 1}
                  </span>
                  <h4 className="font-extrabold tracking-tight text-base text-blue-950 uppercase tracking-wide">
                    {phase.title}
                  </h4>
                  {phase.deadline && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-white border border-slate-200 px-2.5 py-0.5 text-[11px] font-medium text-slate-600">
                      <Clock className="h-3 w-3 text-blue-500" />
                      <span>Due {new Date(phase.deadline).toLocaleString()}</span>
                    </span>
                  )}
                </div>

                <p className="text-xs text-slate-700 leading-relaxed whitespace-pre-line">
                  {phase.instructions}
                </p>

                <div className="flex flex-wrap gap-1.5 pt-0.5">
                  {phase.requireGithub && (
                    <span className="rounded-lg bg-white border border-slate-200 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                      GitHub / Repo Required
                    </span>
                  )}
                  {phase.requireDemo && (
                    <span className="rounded-lg bg-white border border-slate-200 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                      Live Demo Required
                    </span>
                  )}
                  {phase.requireDeck && (
                    <span className="rounded-lg bg-white border border-slate-200 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                      Deck / Doc Required
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => handleMove(idx, -1)}
                  disabled={idx === 0}
                  title="Move Up"
                  className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-100 disabled:opacity-40"
                >
                  <ArrowUp className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => handleMove(idx, 1)}
                  disabled={idx === phases.length - 1}
                  title="Move Down"
                  className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-100 disabled:opacity-40"
                >
                  <ArrowDown className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => startEdit(phase)}
                  title="Edit Phase"
                  className="rounded-lg border border-slate-200 bg-white p-1.5 text-blue-600 hover:bg-blue-50"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => handleDelete(phase.id)}
                  title="Delete Phase"
                  className="rounded-lg border border-slate-200 bg-white p-1.5 text-rose-600 hover:bg-rose-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
