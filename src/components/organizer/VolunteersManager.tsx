"use client";

import React, { useMemo, useState } from "react";
import { useStore, getOrganizerEvents } from "@/lib/store";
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
  Menubar,
  MenubarContent,
  MenubarItem,
  MenubarMenu,
  MenubarTrigger,
} from "@/components/ui/menubar";
import {
  CheckCircle2,
  Copy,
  KeyRound,
  Mail,
  PauseCircle,
  Pencil,
  PlayCircle,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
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
  let out = "Vol";
  for (let i = 0; i < 4; i++) {
    out += letters[Math.floor(Math.random() * letters.length)];
  }
  for (let i = 0; i < 3; i++) {
    out += digits[Math.floor(Math.random() * digits.length)];
  }
  return out;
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

  const [isFormOpen, setIsFormOpen] = useState(true);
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
        <h2 className="font-extrabold tracking-tight text-2xl text-slate-900 uppercase">
          Organizer Owner Access Only
        </h2>
        <p className="text-xs text-slate-600">
          Volunteer accounts can only access their assigned tasks. Only the primary organizer owner can create or modify staff roles.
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
        setFeedback({ type: "success", text: "Volunteer roster synced." });
      }
    } catch {
      // Keep local list in offline mode
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (permissions.length === 0) {
      setFeedback({
        type: "error",
        text: "Select at least one permission for this volunteer.",
      });
      return;
    }

    const scopedIds = scopeAllEvents ? [] : selectedEventIds;
    if (!scopeAllEvents && scopedIds.length === 0) {
      setFeedback({
        type: "error",
        text: "Choose at least one event or select 'All Events'.",
      });
      return;
    }

    setIsSubmitting(true);
    try {
      if (editingVolunteerId) {
        let serverHandled = false;
        try {
          const res = await fetch("/api/auth/organizer", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "updateVolunteer",
              volunteerId: editingVolunteerId,
              name: name.trim(),
              ...(password.trim() ? { password: password.trim() } : {}),
              volunteerRole,
              assignedPermissions: permissions,
              assignedEventIds: scopedIds,
            }),
          });
          const data = await res.json();
          if (res.status === 400) {
            setFeedback({ type: "error", text: data.error || "Update failed." });
            return;
          }
          if (res.ok && data.ok && Array.isArray(data.volunteers)) {
            setVolunteers(data.volunteers);
            serverHandled = true;
          }
        } catch {
          // Offline / test fallback below
        }

        const localRes = updateVolunteerAccount({
          volunteerId: editingVolunteerId,
          name: name.trim(),
          ...(password.trim() ? { password: password.trim() } : {}),
          volunteerRole,
          assignedPermissions: permissions,
          assignedEventIds: scopedIds,
        });
        if (!serverHandled && !localRes.ok) {
          setFeedback({ type: "error", text: localRes.error || "Update failed." });
          return;
        }
        setFeedback({
          type: "success",
          text: `Updated permissions for "${name.trim()}".`,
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

      const generatedId = `vol-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      let serverCreated: Omit<OrganizerAccount, "password"> | null = null;
      try {
        const res = await fetch("/api/auth/organizer", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "createVolunteer",
            id: generatedId,
            name: name.trim(),
            email: email.trim().toLowerCase(),
            password: password.trim(),
            volunteerRole,
            assignedPermissions: permissions,
            assignedEventIds: scopedIds,
          }),
        });
        const data = await res.json();
        if (res.status === 400 || res.status === 403) {
          setFeedback({
            type: "error",
            text: data.error || "Could not create volunteer account.",
          });
          return;
        }
        if (res.ok && data.ok && data.volunteer) {
          serverCreated = data.volunteer;
          if (Array.isArray(data.volunteers)) {
            setVolunteers(data.volunteers);
          }
        }
      } catch {
        // Offline / test environment fallback
      }

      const localRes = createVolunteerAccount({
        id: serverCreated?.id || generatedId,
        name: name.trim(),
        email: email.trim().toLowerCase(),
        password: password.trim(),
        volunteerRole,
        assignedPermissions: permissions,
        assignedEventIds: scopedIds,
      });

      if (!serverCreated && !localRes.ok) {
        setFeedback({
          type: "error",
          text: localRes.error || "Could not create volunteer account.",
        });
        return;
      }

      setFeedback({
        type: "success",
        text: `Created volunteer account for ${name.trim()} (${email.trim().toLowerCase()}). Share their email & password so they can sign in.`,
      });
      resetForm();
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleToggleActive = async (vol: Omit<OrganizerAccount, "password">) => {
    const nextActive = vol.active === false;
    try {
      const res = await fetch("/api/auth/organizer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "updateVolunteer",
          volunteerId: vol.id,
          active: nextActive,
        }),
      });
      const data = await res.json();
      if (res.ok && data.ok && Array.isArray(data.volunteers)) {
        setVolunteers(data.volunteers);
      }
    } catch {
      // Offline mode
    }
    updateVolunteerAccount({ volunteerId: vol.id, active: nextActive });
  };

  const handleDelete = async (vol: Omit<OrganizerAccount, "password">) => {
    try {
      const res = await fetch("/api/auth/organizer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "deleteVolunteer",
          volunteerId: vol.id,
        }),
      });
      const data = await res.json();
      if (res.ok && data.ok && Array.isArray(data.volunteers)) {
        setVolunteers(data.volunteers);
      }
    } catch {
      // Offline mode
    }
    deleteVolunteerAccount(vol.id);
    if (editingVolunteerId === vol.id) {
      resetForm();
    }
  };

  return (
    <div className="space-y-6 py-4 sm:py-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-blue-100 pb-4">
        <div>
          <h2 className="font-extrabold tracking-tight text-2xl sm:text-3xl text-blue-950 uppercase tracking-wide flex items-center gap-2">
            <ShieldCheck className="h-6 w-6 text-blue-600" />
            Volunteer Accounts &amp; Role Access ({volunteers.length})
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Create dedicated login accounts for volunteers and lock each volunteer to only their assigned station tasks (e.g., Gate Scanner + On-Spot + Name List).
          </p>
        </div>

        <Menubar className="self-start sm:self-auto">
          <MenubarMenu>
            <MenubarTrigger>
              <UserPlus className="h-3.5 w-3.5 text-blue-600" />
              <span>Staff</span>
            </MenubarTrigger>
            <MenubarContent align="end">
              <MenubarItem
                onSelect={() => {
                  resetForm();
                  setIsFormOpen(true);
                }}
              >
                <Plus className="h-4 w-4 text-blue-600" />
                <span>New Volunteer Account</span>
              </MenubarItem>
              <MenubarItem onSelect={handleRefreshRoster}>
                <RefreshCw className="h-4 w-4 text-slate-600" />
                <span>Sync Volunteer Roster</span>
              </MenubarItem>
            </MenubarContent>
          </MenubarMenu>
        </Menubar>
      </div>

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
          className="rounded-3xl border border-blue-100 bg-white/95 p-5 sm:p-7 space-y-5 shadow-sm"
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div>
              <h3 className="font-extrabold tracking-tight text-lg sm:text-xl text-blue-950 uppercase tracking-wide">
                {editingVolunteerId ? "Edit Volunteer Permissions" : "Create Volunteer Account"}
              </h3>
              <p className="text-[11px] text-slate-500">
                Volunteers sign in on the main Login page with this email and password and only see tools checked below.
              </p>
            </div>
            {editingVolunteerId && (
              <button
                type="button"
                onClick={resetForm}
                className="rounded-lg border border-slate-200 px-3 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                Cancel Edit
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Volunteer Name
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Volunteer 1 (Gate Desk)"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Volunteer Email
              </label>
              <input
                type="email"
                required
                disabled={Boolean(editingVolunteerId)}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="volunteer1@college.edu"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none disabled:opacity-60"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block font-semibold text-slate-700">
                  {editingVolunteerId ? "Reset Password (optional)" : "Login Password"}
                </label>
                <button
                  type="button"
                  onClick={() => setPassword(generateRandomPassword())}
                  className="text-[11px] font-bold text-blue-600 hover:underline inline-flex items-center gap-1"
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
                    : "Min 8 chars, letter + number"
                }
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          {/* Role Preset Cards */}
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-slate-700">
              1. Choose Volunteer Role Preset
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
                    className={`rounded-2xl border p-3 text-left transition ${
                      isSelected
                        ? "border-blue-600 bg-blue-50/70 ring-1 ring-blue-600"
                        : "border-slate-200 bg-white hover:border-blue-300"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-900">
                        {preset.label}
                      </span>
                      {isSelected && (
                        <CheckCircle2 className="h-4 w-4 text-blue-600 shrink-0" />
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1 leading-snug">
                      {preset.description}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Granular Permission Checkboxes */}
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-slate-700">
              2. Exact Accessible Tools ({permissions.length} selected)
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {ALL_VOLUNTEER_PERMISSIONS.map((perm) => {
                const checked = permissions.includes(perm.id);
                return (
                  <label
                    key={perm.id}
                    className={`flex items-start gap-2.5 rounded-xl border px-3 py-2.5 cursor-pointer transition text-xs ${
                      checked
                        ? "border-emerald-300 bg-emerald-50/50 text-slate-900"
                        : "border-slate-200 bg-slate-50/40 text-slate-600 hover:bg-slate-50"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => handleTogglePermission(perm.id)}
                      className="mt-0.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                    />
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900">{perm.label}</div>
                      <div className="text-[11px] text-slate-500 leading-tight mt-0.5">
                        {perm.description}
                      </div>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>

          {/* Optional Event Scoping */}
          {ownerEvents.length > 0 && (
            <div className="space-y-2 border-t border-slate-100 pt-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-semibold text-slate-700">
                  3. Event Scope
                </label>
                <div className="flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setScopeAllEvents(true)}
                    className={`rounded-lg px-3 py-1 font-semibold transition ${
                      scopeAllEvents
                        ? "bg-blue-600 text-white"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                    }`}
                  >
                    All My Events
                  </button>
                  <button
                    type="button"
                    onClick={() => setScopeAllEvents(false)}
                    className={`rounded-lg px-3 py-1 font-semibold transition ${
                      !scopeAllEvents
                        ? "bg-blue-600 text-white"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                    }`}
                  >
                    Specific Events Only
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
            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-xs sm:text-sm font-bold text-white hover:bg-blue-700 transition shadow-sm disabled:opacity-60"
            >
              <UserCheck className="h-4 w-4" />
              <span>
                {isSubmitting
                  ? "Saving..."
                  : editingVolunteerId
                  ? "Save Volunteer Permissions"
                  : "Create Volunteer Account"}
              </span>
            </button>
          </div>
        </form>
      )}

      {/* Active Volunteers List */}
      <div className="space-y-3">
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
          <Users className="h-3.5 w-3.5" />
          <span>Assigned Volunteers ({volunteers.length})</span>
        </h3>

        {volunteers.length === 0 ? (
          <div className="rounded-3xl border border-slate-200 bg-white p-10 text-center space-y-2 text-xs text-slate-500">
            <Users className="h-8 w-8 text-slate-300 mx-auto" />
            <p className="font-semibold text-slate-700">No volunteer accounts created yet.</p>
            <p>
              Create an account above (for example, <strong>Volunteer 1 — Registration Desk</strong>) so they can log in and only access the tools you assign.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {volunteers.map((vol) => {
              const isActive = vol.active !== false;
              const roleLabel = getRoleDisplayLabel(vol);
              const volPerms = vol.assignedPermissions || [];

              return (
                <div
                  key={vol.id}
                  className={`rounded-2xl border bg-white p-5 shadow-sm flex flex-col justify-between gap-4 transition ${
                    isActive ? "border-slate-200" : "border-amber-200 bg-amber-50/20 opacity-85"
                  }`}
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="font-extrabold tracking-tight text-lg text-blue-950 uppercase tracking-wide truncate">
                            {vol.name}
                          </h4>
                          <span className="rounded-full bg-blue-50 border border-blue-200 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-blue-700">
                            {roleLabel}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                              isActive
                                ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                : "bg-amber-100 text-amber-800 border border-amber-300"
                            }`}
                          >
                            {isActive ? "Active" : "Paused"}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 text-xs text-slate-500 mt-1">
                          <Mail className="h-3 w-3 shrink-0" />
                          <span className="truncate">{vol.email}</span>
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard?.writeText(vol.email).catch(() => {});
                              setCopiedId(vol.id);
                              setTimeout(() => setCopiedId(null), 1500);
                            }}
                            className="text-slate-400 hover:text-blue-600 p-0.5"
                            title="Copy volunteer email"
                          >
                            <Copy className="h-3 w-3" />
                          </button>
                          {copiedId === vol.id && (
                            <span className="text-[10px] font-bold text-emerald-600">
                              Copied!
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {volPerms.map((pId) => {
                        const meta = ALL_VOLUNTEER_PERMISSIONS.find((m) => m.id === pId);
                        return (
                          <span
                            key={pId}
                            className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-semibold text-slate-700"
                          >
                            {meta?.label || pId}
                          </span>
                        );
                      })}
                    </div>

                    <div className="text-[11px] text-slate-500">
                      <span className="font-semibold text-slate-700">Scope: </span>
                      {vol.assignedEventIds && vol.assignedEventIds.length > 0
                        ? vol.assignedEventIds
                            .map(
                              (id) =>
                                ownerEvents.find((ev) => ev.id === id)?.title || id
                            )
                            .join(", ")
                        : "All Organizer Events"}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-slate-100 text-xs">
                    <button
                      type="button"
                      onClick={() => handleStartEdit(vol)}
                      className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50/70 px-3 py-1.5 font-bold text-blue-700 hover:bg-blue-100 transition"
                    >
                      <Pencil className="h-3 w-3" />
                      <span>Edit Role</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleToggleActive(vol)}
                      className={`inline-flex items-center gap-1 rounded-lg border px-3 py-1.5 font-bold transition ${
                        isActive
                          ? "border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100"
                          : "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                      }`}
                    >
                      {isActive ? (
                        <>
                          <PauseCircle className="h-3.5 w-3.5" />
                          <span>Pause</span>
                        </>
                      ) : (
                        <>
                          <PlayCircle className="h-3.5 w-3.5" />
                          <span>Activate</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDelete(vol)}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 font-bold text-rose-700 hover:bg-rose-100 transition"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Remove</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
