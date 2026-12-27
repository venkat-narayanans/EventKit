"use client";

import React, { useState } from "react";
import { useStore } from "@/lib/store";
import { Event, RegisteredTeam, TeamMember } from "@/types";
import {
  X,
  Plus,
  Trash2,
  CheckCircle2,
  Ticket,
} from "lucide-react";

interface OnSpotRegistrationModalProps {
  isOpen: boolean;
  onClose: () => void;
  event: Event;
}

export const OnSpotRegistrationModal: React.FC<OnSpotRegistrationModalProps> = ({
  isOpen,
  onClose,
  event,
}) => {
  const { registerTeam, checkInTeamMembers, currentUser } = useStore();

  const [teamName, setTeamName] = useState("");
  const [leaderName, setLeaderName] = useState("");
  const [leaderEmail, setLeaderEmail] = useState("");
  const [collegeName, setCollegeName] = useState("");
  const [teammates, setTeammates] = useState<
    Array<{ id: string; name: string; email: string }>
  >([]);
  const [paymentStatus, setPaymentStatus] = useState<"free" | "verified" | "pending">(
    event.isPaid ? "verified" : "free"
  );
  const [utrNumber, setUtrNumber] = useState("");
  const [markPresentNow, setMarkPresentNow] = useState(true);
  const [createdTeam, setCreatedTeam] = useState<RegisteredTeam | null>(null);

  if (!isOpen) return null;

  const handleAddMember = () => {
    if (teammates.length < Math.max(0, event.teamSizeMax - 1)) {
      setTeammates((prev) => [
        ...prev,
        { id: `spot-m-${Date.now()}-${prev.length + 2}`, name: "", email: "" },
      ]);
    }
  };

  const handleRemoveMember = (idx: number) => {
    setTeammates((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleUpdateMember = (
    idx: number,
    field: "name" | "email",
    val: string
  ) => {
    setTeammates((prev) =>
      prev.map((m, i) => (i === idx ? { ...m, [field]: val } : m))
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!teamName.trim() || !leaderName.trim() || !leaderEmail.trim()) return;
    // Somebody whose fee is open cannot be inside already.
    const isPresent = markPresentNow && !(event.isPaid && paymentStatus === "pending");

    const members: TeamMember[] = [
      {
        id: "m1",
        name: leaderName.trim(),
        email: leaderEmail.trim(),
        college: collegeName.trim() || "Walk-in",
        role: "lead",
        present: isPresent,
      },
    ];

    teammates.forEach((tm, idx) => {
      if (tm.name.trim()) {
        members.push({
          id: tm.id || `m${idx + 2}`,
          name: tm.name.trim(),
          email: tm.email.trim(),
          college: collegeName.trim() || "Walk-in",
          role: "member",
          present: isPresent,
        });
      }
    });

    const registered = registerTeam({
      eventId: event.id,
      registrationSource: "on_spot",
      teamName: teamName.trim(),
      leaderName: leaderName.trim(),
      leaderEmail: leaderEmail.trim(),
      collegeName: collegeName.trim() || "Walk-in",
      members,
      paymentStatus: event.isPaid ? paymentStatus : "free",
      utrNumber: event.isPaid && utrNumber.trim() ? utrNumber.trim() : undefined,
    });

    if (isPresent) {
      checkInTeamMembers(registered.id);
    }

    setCreatedTeam(registered);
  };

  const handleResetAndAddAnother = () => {
    setTeamName("");
    setLeaderName("");
    setLeaderEmail("");
    setCollegeName("");
    setTeammates([]);
    setUtrNumber("");
    setPaymentStatus(event.isPaid ? "verified" : "free");
    setCreatedTeam(null);
  };

  return (
    <div
      className="ws-scrim fixed inset-0 !mt-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="ws-window w-full max-w-xl rounded-3xl border border-slate-200 bg-white p-5 sm:p-6 shadow-2xl space-y-5 my-4 max-h-[92dvh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between border-b border-slate-100 pb-3">
          <div>
            <div className="text-xs font-semibold text-blue-600">
              {event.title}
            </div>
            <h2 className="font-semibold tracking-tight text-2xl text-slate-900 mt-0.5">
              <span>Add a walk-in</span>
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {typeof navigator !== "undefined" && navigator.onLine === false && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-900">
            You are offline. This is saved on the device and sent when the connection returns.
          </div>
        )}

        {createdTeam ? (
          <div className="space-y-4">
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-5 text-center space-y-2">
              <CheckCircle2 className="h-9 w-9 text-emerald-600 mx-auto" />
              <h3 className="font-semibold tracking-tight text-2xl text-emerald-950">
                Registered
              </h3>
              <p className="text-xs sm:text-sm text-emerald-800">
                <strong>{createdTeam.teamName}</strong> has been added to{" "}
                <strong>{event.title}</strong>
                {createdTeam.members.some((m) => m.present) ? " and marked present." : "."}
              </p>
              <div className="inline-flex items-center gap-2 rounded-xl bg-white border border-emerald-200 px-4 py-2 text-sm font-semibold text-blue-700 tabular-nums mt-1">
                <Ticket className="h-4 w-4 text-slate-500" />
                <span>{createdTeam.ticketId}</span>
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={handleResetAndAddAnother}
                className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-2 text-xs sm:text-sm font-semibold text-blue-700 hover:bg-blue-100"
              >
                Add another
              </button>
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl bg-slate-900 px-5 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-slate-700"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4 text-xs sm:text-sm">
            <div>
              <label className="font-semibold text-slate-700 block">
                Squad name
              </label>
              <input
                type="text"
                required
                placeholder="Team Kaveri"
                value={teamName}
                onChange={(e) => setTeamName(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-slate-900 placeholder:text-slate-500 focus:bg-white focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="font-semibold text-slate-700 block">
                  Team lead
                </label>
                <input
                  type="text"
                  required
                  placeholder="Full name"
                  value={leaderName}
                  onChange={(e) => setLeaderName(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-slate-900 placeholder:text-slate-500 focus:bg-white focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700 block">
                  Email
                </label>
                <input
                  type="email"
                  required
                  placeholder="participant@college.edu"
                  value={leaderEmail}
                  onChange={(e) => setLeaderEmail(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-slate-900 placeholder:text-slate-500 focus:bg-white focus:border-blue-600 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="font-semibold text-slate-700 block">
                College
              </label>
              <input
                type="text"
                required
                placeholder="College name"
                value={collegeName}
                onChange={(e) => setCollegeName(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-slate-900 placeholder:text-slate-500 focus:bg-white focus:border-blue-600 focus:outline-none"
              />
            </div>

            {event.teamSizeMax > 1 && (
              <div className="space-y-2 border-t border-slate-100 pt-3">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-700 text-xs">
                    Other members ({teammates.length + 1} / {event.teamSizeMax} max)
                  </span>
                  {teammates.length < event.teamSizeMax - 1 && (
                    <button
                      type="button"
                      onClick={handleAddMember}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:underline"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Add member</span>
                    </button>
                  )}
                </div>

                {teammates.map((tm, idx) => (
                  <div key={tm.id} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                    <input
                      type="text"
                      required={Boolean(tm.email.trim())}
                      placeholder={`Member ${idx + 2} name`}
                      value={tm.name}
                      onChange={(e) => handleUpdateMember(idx, "name", e.target.value)}
                      className="sm:col-span-5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-500 focus:bg-white focus:border-blue-600 focus:outline-none"
                    />
                    <input
                      type="email"
                      placeholder="Email (optional)"
                      value={tm.email}
                      onChange={(e) => handleUpdateMember(idx, "email", e.target.value)}
                      className="sm:col-span-6 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-500 focus:bg-white focus:border-blue-600 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => handleRemoveMember(idx)}
                      className="sm:col-span-1 p-2 text-slate-500 hover:text-rose-600 justify-self-end"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {event.isPaid && (
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="font-semibold text-slate-700 block">
                    Payment
                  </label>
                  <select
                    value={paymentStatus}
                    onChange={(e) =>
                      setPaymentStatus(e.target.value as "free" | "verified" | "pending")
                    }
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-slate-900 focus:border-blue-600 focus:outline-none"
                  >
                    <option value="verified">Paid</option>
                    <option value="pending">Not paid yet</option>
                    {currentUser?.accountRole !== "volunteer" && <option value="free">No fee</option>}
                  </select>
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block">
                    Receipt or UPI reference (optional)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. DESK-104 or UTR"
                    value={utrNumber}
                    onChange={(e) => setUtrNumber(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
              </div>
            )}

            <label className="flex items-center gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 cursor-pointer text-xs font-semibold text-emerald-900">
              <input
                type="checkbox"
                checked={markPresentNow && !(event.isPaid && paymentStatus === "pending")}
                disabled={event.isPaid && paymentStatus === "pending"}
                onChange={(e) => setMarkPresentNow(e.target.checked)}
                className="h-4 w-4 rounded accent-emerald-600"
              />
              <span>
                {event.isPaid && paymentStatus === "pending" ? "They can come in once the fee is paid" : "Mark everyone present now"}
              </span>
            </label>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs sm:text-sm font-semibold text-slate-600 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-slate-900 px-5 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-slate-700 transition "
              >
                Register
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
