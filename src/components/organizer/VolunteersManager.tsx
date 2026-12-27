"use client";

import React, { useMemo, useState } from "react";
import { Avatar, btn, Empty, PageHeader, Switch } from "./ui";
import { canSyncWithServer, useStore, getOrganizerEvents } from "@/lib/store";
import {
  ALL_VOLUNTEER_PERMISSIONS,
  getRoleDisplayLabel,
  VOLUNTEER_ROLE_PRESETS,
} from "@/lib/permissions";
import type {
  OrganizerAccount,
  VolunteerPermission,
  VolunteerRoleId,
} from "@/types";
import {
  CheckCircle2,
  KeyRound,
  ShieldAlert,
  X,
} from "lucide-react";

const ROLE_ORDER: VolunteerRoleId[] = [
  "registration_desk",
  "gate_only",
  "submissions_desk",
  "mentor_desk",
  "judging_panel",
  "certificate_desk",
  "sponsor_desk",
  "custom",
];

function generateRandomPassword(): string {
  const letters = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  const digits = "23456789";
  // Math.random can be guessed. This is a real password.
  const picks = crypto.getRandomValues(new Uint32Array(11));
  return Array.from(picks, (n, i) => (i < 8 ? letters[n % letters.length] : digits[n % digits.length])).join("");
}

export const VolunteersManager: React.FC = () => {
  const {
    currentUser,
    events,
    volunteers,
    setVolunteers,
    createVolunteerAccount,
    updateVolunteerAccount,
    deleteVolunteerAccount,
  } = useStore();

  const ownerEvents = useMemo(
    () => getOrganizerEvents(events, currentUser),
    [events, currentUser]
  );

  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingVolunteerId, setEditingVolunteerId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [volunteerRole, setVolunteerRole] =
    useState<VolunteerRoleId>("registration_desk");
  const [permissions, setPermissions] = useState<VolunteerPermission[]>(
    VOLUNTEER_ROLE_PRESETS.registration_desk.permissions
  );
  const [scopeAllEvents, setScopeAllEvents] = useState(true);
  const [selectedEventIds, setSelectedEventIds] = useState<string[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  if (!currentUser || currentUser.accountRole === "volunteer") {
    return (
      <div className="my-8 rounded-3xl border border-amber-200 bg-amber-50/70 p-8 text-center max-w-xl mx-auto space-y-2">
        <ShieldAlert className="h-8 w-8 text-amber-600 mx-auto" />
        <h2 className="font-semibold tracking-tight text-2xl text-slate-900">
          Only the organiser can open this
        </h2>
        <p className="text-xs text-slate-600">
          Ask the organiser if you need access to another page.
        </p>
      </div>
    );
  }

  const resetForm = () => {
    setEditingVolunteerId(null);
    setName("");
    setEmail("");
    setPassword("");
    setVolunteerRole("registration_desk");
    setPermissions(VOLUNTEER_ROLE_PRESETS.registration_desk.permissions);
    setScopeAllEvents(true);
    setSelectedEventIds([]);
  };

  const handleSelectRolePreset = (roleId: VolunteerRoleId) => {
    setVolunteerRole(roleId);
    if (roleId !== "custom") {
      setPermissions([...VOLUNTEER_ROLE_PRESETS[roleId].permissions]);
    }
  };

  const handleTogglePermission = (perm: VolunteerPermission) => {
    setPermissions((prev) => {
      const exists = prev.includes(perm);
      const next = exists ? prev.filter((p) => p !== perm) : [...prev, perm];
      // Automatically detect if selection still matches a named preset
      const matchingPreset = ROLE_ORDER.find(
        (r) =>
          r !== "custom" &&
          VOLUNTEER_ROLE_PRESETS[r].permissions.length === next.length &&
          VOLUNTEER_ROLE_PRESETS[r].permissions.every((p) => next.includes(p))
      );
      setVolunteerRole(matchingPreset || "custom");
      return next;
    });
  };

  const handleToggleEventScope = (eventId: string) => {
    setSelectedEventIds((prev) =>
      prev.includes(eventId)
        ? prev.filter((id) => id !== eventId)
        : [...prev, eventId]
    );
  };

  const handleStartEdit = (vol: Omit<OrganizerAccount, "password">) => {
    setEditingVolunteerId(vol.id);
    setName(vol.name);
    setEmail(vol.email);
    setPassword("");
    setVolunteerRole(vol.volunteerRole || "custom");
    setPermissions(vol.assignedPermissions || []);
    if (vol.assignedEventIds && vol.assignedEventIds.length > 0) {
      setScopeAllEvents(false);
      setSelectedEventIds(vol.assignedEventIds);
    } else {
      setScopeAllEvents(true);
      setSelectedEventIds([]);
    }
    setIsFormOpen(true);
    setFeedback(null);
  };

  const handleRefreshRoster = async () => {
    setFeedback(null);
    try {
      const res = await fetch("/api/auth/organizer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "listVolunteers" }),
      });
      const data = await res.json();
      if (res.ok && data.ok && Array.isArray(data.volunteers)) {
        setVolunteers(data.volunteers);
        setFeedback({ type: "success", text: "Up to date." });
      }
    } catch {
      // Keep local list in offline mode
    }
  };

  /** Returns the problem to show, or null when the server saved the change. */
  const sendToServer = async (
    action: string,
    payload: Record<string, unknown>
  ): Promise<string | null> => {
    if (!canSyncWithServer()) return null;
    try {
      const res = await fetch("/api/auth/organizer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...payload }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) return data.error || "The server did not save this change.";
      if (Array.isArray(data.volunteers)) setVolunteers(data.volunteers);
      return null;
    } catch {
      return "The server cannot be reached. Volunteer accounts need a connection.";
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (permissions.length === 0) {
      setFeedback({
        type: "error",
        text: "Choose at least one page for this volunteer.",
      });
      return;
    }

    const scopedIds = scopeAllEvents ? [] : selectedEventIds;
    if (!scopeAllEvents && scopedIds.length === 0) {
      setFeedback({
        type: "error",
        text: "Choose at least one event, or all events.",
      });
      return;
    }

    setIsSubmitting(true);
    try {
      if (editingVolunteerId) {
        const changes = {
          volunteerId: editingVolunteerId,
          name: name.trim(),
          ...(password.trim() ? { password: password.trim() } : {}),
          volunteerRole,
          assignedPermissions: permissions,
          assignedEventIds: scopedIds,
        };
        const error = await sendToServer("updateVolunteer", changes);
        const localRes = error ? null : updateVolunteerAccount(changes);
        if (error || (!canSyncWithServer() && !localRes?.ok)) {
          setFeedback({ type: "error", text: error || localRes?.error || "Update failed." });
          return;
        }
        setFeedback({
          type: "success",
          text: `Saved changes for ${name.trim()}.`,
        });
        resetForm();
        return;
      }

      // Create new volunteer account
      if (!password.trim() || password.trim().length < 8) {
        setFeedback({
          type: "error",
          text: "Password must be at least 8 characters and include a letter and number.",
        });
        return;
      }

      const account = {
        name: name.trim(),
        email: email.trim().toLowerCase(),
        password: password.trim(),
        volunteerRole,
        assignedPermissions: permissions,
        assignedEventIds: scopedIds,
      };
      const error = canSyncWithServer()
        ? await sendToServer("createVolunteer", account)
        : createVolunteerAccount(account).error;
      if (error) {
        setFeedback({ type: "error", text: error });
        return;
      }

      setFeedback({
        type: "success",
        text: `${name.trim()} can sign in now. Share the email and password with them.`,
      });
      resetForm();
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleToggleActive = async (vol: Omit<OrganizerAccount, "password">) => {
    const nextActive = vol.active === false;
    const error = await sendToServer("updateVolunteer", {
      volunteerId: vol.id,
      active: nextActive,
    });
    if (error) {
      setFeedback({ type: "error", text: error });
      return;
    }
    updateVolunteerAccount({ volunteerId: vol.id, active: nextActive });
  };

  const handleDelete = async (vol: Omit<OrganizerAccount, "password">) => {
    const error = await sendToServer("deleteVolunteer", { volunteerId: vol.id });
    if (error) {
      setFeedback({ type: "error", text: error });
      return;
    }
    deleteVolunteerAccount(vol.id);
    if (editingVolunteerId === vol.id) {
      resetForm();
    }
  };

  return (
    <div className="space-y-8">
      <PageHeader title="Volunteers" text="Give each volunteer a login that opens only the pages they need.">
        <button type="button" onClick={handleRefreshRoster} className={btn.quiet}>
          Refresh list
        </button>
        <button
          type="button"
          onClick={() => {
            resetForm();
            setIsFormOpen(true);
          }}
          className={btn.primary}
        >
          Add volunteer
        </button>
      </PageHeader>

      {feedback && (
        <div
          role="status"
          className={`flex items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-xs font-semibold ${
            feedback.type === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-rose-200 bg-rose-50 text-rose-700"
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="p-1 hover:opacity-70"
            aria-label="Dismiss message"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Create / Edit Volunteer Panel */}
      {isFormOpen && (
        <form
          onSubmit={handleSubmit}
          className="ws-panel ws-open p-5 sm:p-7 space-y-5"
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div>
              <h3 className="font-semibold tracking-tight text-lg sm:text-xl text-slate-900">
                {editingVolunteerId ? "Edit volunteer" : "Add a volunteer"}
              </h3>
              <p className="text-sm text-slate-600">
                They sign in on the home page with this email and password.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                resetForm();
                setIsFormOpen(false);
              }}
              className={btn.quiet}
            >
              Cancel
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Name
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Priya Nair"
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Email
              </label>
              <input
                type="email"
                required
                disabled={Boolean(editingVolunteerId)}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="volunteer1@college.edu"
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none disabled:opacity-60"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block font-semibold text-slate-700">
                  {editingVolunteerId ? "New password (optional)" : "Password"}
                </label>
                <button
                  type="button"
                  onClick={() => setPassword(generateRandomPassword())}
                  className="text-xs font-semibold text-blue-600 hover:underline inline-flex items-center gap-1"
                >
                  <KeyRound className="h-3 w-3" />
                  Generate
                </button>
              </div>
              <input
                type="text"
                required={!editingVolunteerId}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={
                  editingVolunteerId
                    ? "Leave blank to keep existing password"
                    : "At least 8 characters, with a number"
                }
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          {/* Role Preset Cards */}
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-slate-700">
              Role
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {ROLE_ORDER.map((roleId) => {
                const preset = VOLUNTEER_ROLE_PRESETS[roleId];
                const isSelected = volunteerRole === roleId;
                return (
                  <button
                    key={roleId}
                    type="button"
                    onClick={() => handleSelectRolePreset(roleId)}
                    className={`ws-press flex flex-col items-stretch justify-start rounded-2xl border p-3 text-left ${
                      isSelected
                        ? "border-blue-600 bg-blue-50/70 ring-1 ring-blue-600"
                        : "border-slate-200 bg-white hover:border-blue-300"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-slate-900">
                        {preset.label}
                      </span>
                      {isSelected && (
                        <CheckCircle2 className="h-4 w-4 text-slate-500 shrink-0" />
                      )}
                    </div>
                    <p className="text-sm text-slate-600 mt-1 leading-snug">
                      {preset.description}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          <fieldset>
            <legend className="text-sm font-semibold text-slate-700">Pages they can open</legend>
            <div className="mt-2 grid gap-x-6 sm:grid-cols-2 lg:grid-cols-3">
              {ALL_VOLUNTEER_PERMISSIONS.map((perm) => (
                <label key={perm.id} className="flex cursor-pointer items-start gap-3 py-2 text-sm" title={perm.description}>
                  <input
                    type="checkbox"
                    checked={permissions.includes(perm.id)}
                    onChange={() => handleTogglePermission(perm.id)}
                    className="mt-0.5 h-4 w-4 accent-blue-600"
                  />
                  <span className="text-slate-900">{perm.label}</span>
                </label>
              ))}
            </div>
          </fieldset>

          {/* Optional Event Scoping */}
          {ownerEvents.length > 0 && (
            <div className="space-y-2 border-t border-slate-100 pt-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-semibold text-slate-700">
                  Events
                </label>
                <div className="flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setScopeAllEvents(true)}
                    className={`rounded-lg px-3 py-1 font-semibold transition ${
                      scopeAllEvents
                        ? "bg-slate-900 text-white"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                    }`}
                  >
                    All events
                  </button>
                  <button
                    type="button"
                    onClick={() => setScopeAllEvents(false)}
                    className={`rounded-lg px-3 py-1 font-semibold transition ${
                      !scopeAllEvents
                        ? "bg-slate-900 text-white"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                    }`}
                  >
                    Only some events
                  </button>
                </div>
              </div>

              {!scopeAllEvents && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {ownerEvents.map((ev) => {
                    const selected = selectedEventIds.includes(ev.id);
                    return (
                      <label
                        key={ev.id}
                        className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                          selected
                            ? "border-blue-500 bg-blue-50 text-blue-800"
                            : "border-slate-200 bg-white text-slate-600"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={selected}
                          onChange={() => handleToggleEventScope(ev.id)}
                          className="rounded border-slate-300 text-blue-600"
                        />
                        <span>{ev.title}</span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          <div className="flex justify-end pt-2">
            <button type="submit" disabled={isSubmitting} className={btn.primary}
            >
                            <span>
                {isSubmitting
                  ? "Saving"
                  : editingVolunteerId
                  ? "Save changes"
                  : "Add volunteer"}
              </span>
            </button>
          </div>
        </form>
      )}

      {volunteers.length === 0 ? (
        !isFormOpen && (
          <Empty title="No volunteers yet" text="Add one login for each desk, such as the gate or the lunch counter." />
        )
      ) : (
        <ul className="ws-panel divide-y divide-slate-200 overflow-hidden">
          {volunteers.map((vol) => {
            const isActive = vol.active !== false;
            const pages = (vol.assignedPermissions || []).map(
              (id) => ALL_VOLUNTEER_PERMISSIONS.find((m) => m.id === id)?.label || id
            );
            const eventNames = (vol.assignedEventIds || []).map(
              (id) => ownerEvents.find((ev) => ev.id === id)?.title || id
            );
            return (
              <li key={vol.id} className="flex flex-col gap-3 p-4 transition-colors duration-100 hover:bg-slate-50 sm:p-5 md:flex-row md:items-center md:justify-between md:gap-8">
                <div className={`flex min-w-0 gap-4 transition-opacity duration-200 ${isActive ? "" : "opacity-70"}`}>
                <Avatar name={vol.name} className="h-11 w-11 text-sm" />
                <div className="min-w-0 text-sm">
                  <h2 className="text-lg font-semibold leading-snug">
                    {vol.name}
                    <span className="ml-2 text-sm font-normal text-slate-600">
                      {getRoleDisplayLabel(vol)}
                      {!isActive && ", paused"}
                    </span>
                  </h2>
                  <p className="truncate text-slate-600">
                    {vol.email}
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(vol.email).catch(() => {});
                        setCopiedId(vol.id);
                        setTimeout(() => setCopiedId(null), 1500);
                      }}
                      aria-label={`Copy the email of ${vol.name}`}
                      className="ml-2 text-blue-600 underline-offset-4 hover:underline"
                    >
                      {copiedId === vol.id ? "Copied" : "Copy"}
                    </button>
                  </p>
                  <p className="mt-1 text-slate-600">
                    Opens {pages.join(", ") || "no pages"} for{" "}
                    {eventNames.length > 0 ? eventNames.join(", ") : "all events"}.
                  </p>
                </div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Switch on={isActive} label={`${vol.name} can sign in`} onChange={() => handleToggleActive(vol)} />
                  <button type="button" onClick={() => handleStartEdit(vol)} className={btn.quiet}>
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(vol)}
                    className={`${btn.quiet} hover:bg-rose-50 hover:text-rose-700`}
                  >
                    Remove
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};
