"use client";

import React, { useEffect, useState } from "react";
import { useStore } from "@/lib/store";
import { Event, EventCategory, EventPhase } from "@/types";
import { MAX_FEE_RUPEES, ONLINE_CHARGE_PERCENT, paysOnline, squadPrice } from "@/lib/teamFee";
import { EventExtras, extrasOf } from "./EventExtras";
import { usePayees } from "./usePayees";
import { X, Sparkles, Pencil, Plus, Trash2 } from "lucide-react";

interface CreateEventModalProps {
  isOpen: boolean;
  onClose: () => void;
  editingEvent?: Event | null;
}

const DEFAULT_RULES = [
  "Bring your college ID card",
  "Copied or pre-built work is disqualified",
  "The judges' decision is final",
];

/** A new event starts a month from now until the organiser picks a date. */
function dateFromToday(days: number, time: string): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${time}`;
}

export const CreateEventModal: React.FC<CreateEventModalProps> = ({
  isOpen,
  onClose,
  editingEvent = null,
}) => {
  const { createEvent, updateEvent } = useStore();
  const isEditMode = Boolean(editingEvent);

  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<EventCategory>("hackathon");
  const [tagline, setTagline] = useState("");
  const [description, setDescription] = useState("");
  const [venue, setVenue] = useState("");
  const [startDate, setStartDate] = useState(() => dateFromToday(30, "09:00"));
  const [endDate, setEndDate] = useState(() => dateFromToday(31, "18:00"));
  const [registrationDeadline, setRegistrationDeadline] = useState(() => dateFromToday(29, "23:59"));
  const [isPaid, setIsPaid] = useState(false);
  const [feeMethod, setFeeMethod] = useState<"upi" | "online">("upi");
  /** What the college gets per squad. Paid to a UPI ID, that is also the price. */
  const [fee, setFee] = useState(500);
  const { summary: payees } = usePayees(isOpen && isPaid);
  const online = feeMethod === "online";
  const onlinePrice = fee >= 1 && fee <= MAX_FEE_RUPEES ? squadPrice(fee, ONLINE_CHARGE_PERCENT) : 0;
  /** An event that already charges this way can still be edited. */
  const missingPayee =
    payees !== null &&
    !(editingEvent?.isPaid && paysOnline(editingEvent) === online) &&
    !(online ? payees.hasAccount : payees.hasUpi);
  const [maxTeams, setMaxTeams] = useState(40);
  const [teamSizeMin, setTeamSizeMin] = useState(2);
  const [teamSizeMax, setTeamSizeMax] = useState(4);
  const [prizePool, setPrizePool] = useState("");
  const [prizeFirst, setPrizeFirst] = useState("");
  const [prizeSecond, setPrizeSecond] = useState("");
  const [prizeThird, setPrizeThird] = useState("");
  const [rulesText, setRulesText] = useState(DEFAULT_RULES.join("\n"));
  const [phases, setPhases] = useState<EventPhase[]>([]);
  const [extras, setExtras] = useState(() => extrasOf());
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setProblem(null);
    setExtras(extrasOf(editingEvent));

    if (editingEvent) {
      setTitle(editingEvent.title);
      setCategory(editingEvent.category);
      setTagline(editingEvent.tagline);
      setDescription(editingEvent.description);
      setVenue(editingEvent.venue);
      setStartDate(editingEvent.startDate.slice(0, 16));
      setEndDate(editingEvent.endDate.slice(0, 16));
      setRegistrationDeadline(
        (editingEvent.registrationDeadline || editingEvent.startDate).slice(0, 16)
      );
      setIsPaid(editingEvent.isPaid);
      setFeeMethod(editingEvent.feeMethod || "upi");
      setFee(editingEvent.feeReceives || editingEvent.ticketPrice || 500);
      setMaxTeams(editingEvent.maxTeams);
      setTeamSizeMin(editingEvent.teamSizeMin);
      setTeamSizeMax(editingEvent.teamSizeMax);
      setPrizePool(editingEvent.prizes?.pool || "");
      setPrizeFirst(editingEvent.prizes?.first || "");
      setPrizeSecond(editingEvent.prizes?.second || "");
      setPrizeThird(editingEvent.prizes?.third || "");
      setRulesText((editingEvent.rules || []).join("\n"));
      setPhases(editingEvent.phases || []);
    } else {
      setTitle("");
      setCategory("hackathon");
      setTagline("");
      setDescription("");
      setVenue("");
      setStartDate(dateFromToday(30, "09:00"));
      setEndDate(dateFromToday(31, "18:00"));
      setRegistrationDeadline(dateFromToday(29, "23:59"));
      setIsPaid(false);
      setFeeMethod("upi");
      setFee(500);
      setMaxTeams(40);
      setTeamSizeMin(2);
      setTeamSizeMax(4);
      setPrizePool("");
      setPrizeFirst("");
      setPrizeSecond("");
      setPrizeThird("");
      setRulesText(DEFAULT_RULES.join("\n"));
      setPhases([]);
    }
  }, [editingEvent, isOpen]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || (isPaid && missingPayee)) return;
    const wrong =
      endDate <= startDate
        ? "The event has to end after it starts."
        : registrationDeadline > endDate
        ? "Registration has to close before the event ends."
        : Number(teamSizeMin) > Number(teamSizeMax)
        ? "The largest squad cannot be smaller than the smallest."
        : null;
    setProblem(wrong);
    if (wrong) return;

    const parsedRules = rulesText
      .split(/\r?\n/)
      .map((r) => r.trim())
      .filter((r) => r.length > 0);

    const payload = {
      ...extras,
      onlineLink: extras.onlineLink.trim(),
      title: title.trim(),
      category,
      tagline: tagline.trim(),
      description: description.trim(),
      accentColor:
        category === "hackathon"
          ? "#3b82f6"
          : category === "robotics"
          ? "#f59e0b"
          : "#10b981",
      venue: venue.trim(),
      startDate,
      endDate,
      registrationDeadline: registrationDeadline || startDate,
      teamSizeMin: Number(teamSizeMin),
      teamSizeMax: Math.max(Number(teamSizeMin), Number(teamSizeMax)),
      maxTeams: Number(maxTeams),
      isPaid,
      // The server decides the price of an online payment and the UPI ID again.
      ticketPrice: !isPaid ? 0 : online ? onlinePrice : Math.round(fee),
      upiId: isPaid && !online ? payees?.activeUpi || editingEvent?.upiId : undefined,
      feeMethod: isPaid ? (online ? ("online" as const) : ("upi" as const)) : undefined,
      feeReceives: isPaid && online ? Math.round(fee) : undefined,
      prizes: {
        // What is left empty stays empty. Students read this as a promise.
        first: prizeFirst.trim(),
        second: prizeSecond.trim(),
        third: prizeThird.trim(),
        pool: prizePool.trim(),
      },
      rules: parsedRules,
      phases: phases
        .filter((p) => p.title.trim().length > 0)
        .map((p, idx) => ({
          ...p,
          id: p.id || `phase-${Date.now()}-${idx + 1}`,
          order: idx + 1,
          title: p.title.trim(),
          instructions: p.instructions.trim() || "Hand in your work for this phase.",
        })),
    };

    if (editingEvent) {
      updateEvent(editingEvent.id, payload);
    } else {
      createEvent({
        festId: "campus-fest-1",
        ...payload,
      });
    }

    onClose();
  };

  return (
    <div
      onClick={onClose}
      className="ws-scrim fixed inset-0 !mt-0 z-50 flex items-center justify-center bg-slate-900/60 p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="ws-window relative w-full max-w-2xl max-h-[90dvh] overflow-y-auto rounded-3xl border border-slate-200 bg-white p-5 sm:p-8 shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-600 text-white">
              {isEditMode ? (
                <Pencil className="h-4 w-4" />
              ) : (
                <Plus className="h-4 w-4" />
              )}
            </div>
            <div>
              <h2 className="font-semibold tracking-tight text-2xl text-slate-900 leading-none">
                {isEditMode ? "Edit event" : "New event"}
              </h2>
              {isEditMode && (
                <p className="text-sm text-slate-600 mt-0.5">
                  Students see changes as soon as you save.
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="rounded-xl p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-700 transition"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4 text-xs">
          {/* Title */}
          <div>
            <label className="font-semibold text-slate-700">Event name</label>
            <input
              type="text"
              required
              placeholder="Hack the Monsoon"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-slate-900 placeholder-slate-500 focus:border-blue-600 focus:bg-white focus:outline-none"
            />
          </div>

          {/* Category + Venue */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="font-semibold text-slate-700">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as EventCategory)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
              >
                <option value="hackathon">Hackathon</option>
                <option value="symposium">Technical Symposium</option>
                <option value="paper_presentation">Paper Presentation</option>
                <option value="robotics">Robotics Challenge</option>
                <option value="coding_contest">Speed Coding</option>
                <option value="project_expo">Project Expo</option>
                <option value="workshop">Technical Workshop</option>
              </select>
            </div>

            <div>
              <label className="font-semibold text-slate-700">Venue</label>
              <input
                type="text"
                required
                placeholder="Main Auditorium, Block C"
                value={venue}
                onChange={(e) => setVenue(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-slate-900 placeholder-slate-500 focus:border-blue-600 focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          {/* Tagline & Description */}
          <div>
            <label className="font-semibold text-slate-700">Short summary</label>
            <input
              type="text"
              placeholder="A 24-hour build on flood and water problems"
              value={tagline}
              onChange={(e) => setTagline(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-slate-900 placeholder-slate-500 focus:border-blue-600 focus:bg-white focus:outline-none"
            />
          </div>

          <div>
            <label className="font-semibold text-slate-700">Description</label>
            <textarea
              rows={2}
              placeholder="What happens, who it is for and what to bring"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-slate-900 placeholder-slate-500 focus:border-blue-600 focus:bg-white focus:outline-none"
            />
          </div>

          {/* Schedule: Start Date, End Date, Reg Deadline */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="font-semibold text-slate-700">Starts</label>
              <input
                type="datetime-local"
                required
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
              />
            </div>
            <div>
              <label className="font-semibold text-slate-700">Ends</label>
              <input
                type="datetime-local"
                required
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
              />
            </div>
            <div>
              <label className="font-semibold text-slate-700">Registration closes</label>
              <input
                type="datetime-local"
                required
                value={registrationDeadline}
                onChange={(e) => setRegistrationDeadline(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          {/* Capacity & Squad Size */}
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="font-semibold text-slate-700">Most squads</label>
              <input
                type="number"
                min={1}
                max={2000}
                value={maxTeams}
                onChange={(e) => setMaxTeams(Number(e.target.value))}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
              />
            </div>
            <div>
              <label className="font-semibold text-slate-700">Smallest squad</label>
              <input
                type="number"
                min={1}
                max={10}
                value={teamSizeMin}
                onChange={(e) => setTeamSizeMin(Number(e.target.value))}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
              />
            </div>
            <div>
              <label className="font-semibold text-slate-700">Largest squad</label>
              <input
                type="number"
                min={1}
                max={10}
                value={teamSizeMax}
                onChange={(e) => setTeamSizeMax(Number(e.target.value))}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          {/* Prize Pool Breakdown */}
          <div className="rounded-2xl border border-slate-200 bg-blue-50/40 p-4 space-y-3">
            <h3 className="font-semibold tracking-tight text-base text-slate-900">
              Prizes (optional)
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div>
                <label className="font-medium text-slate-700">Total</label>
                <input
                  type="text"
                  value={prizePool}
                  onChange={(e) => setPrizePool(e.target.value)}
                  placeholder="₹25,000"
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="font-medium text-slate-700">First</label>
                <input
                  type="text"
                  value={prizeFirst}
                  placeholder="Trophy and ₹12,000"
                  onChange={(e) => setPrizeFirst(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="font-medium text-slate-700">Second</label>
                <input
                  type="text"
                  value={prizeSecond}
                  placeholder="Trophy and ₹8,000"
                  onChange={(e) => setPrizeSecond(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="font-medium text-slate-700">Third</label>
                <input
                  type="text"
                  value={prizeThird}
                  placeholder="Trophy and ₹5,000"
                  onChange={(e) => setPrizeThird(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* Registration Fee & UPI Settings */}
          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-semibold tracking-tight text-base text-slate-900">
                  Entry fee
                </h3>
                <div className="text-sm text-slate-600">
                  Squads pay when they register
                </div>
              </div>
              <input
                type="checkbox"
                checked={isPaid}
                onChange={(e) => setIsPaid(e.target.checked)}
                className="h-4 w-4 rounded accent-blue-600 cursor-pointer"
              />
            </div>

            {isPaid && (
              <div className="space-y-3 border-t border-slate-200 pt-3">
                <fieldset className="grid gap-2 sm:grid-cols-2">
                  <legend className="sr-only">How squads pay</legend>
                  {(
                    [
                      ["upi", "To your UPI ID", "No charge. You check each payment and confirm it."],
                      ["online", "Cards and UPI, with your Razorpay", "Confirmed for you. Squads pay a little more to cover the charge."],
                    ] as const
                  ).map(([id, name, note]) => {
                    const isPicked = (id === "online") === online;
                    return (
                      <label
                        key={id}
                        className={`flex cursor-pointer gap-2.5 rounded-xl border bg-white p-3 ${isPicked ? "border-blue-600" : "border-slate-300"}`}
                      >
                        <input type="radio" name="feeMethod" checked={isPicked} onChange={() => setFeeMethod(id)} className="mt-1 accent-blue-600" />
                        <span>
                          <span className="block font-semibold text-slate-900">{name}</span>
                          <span className="block text-sm text-slate-600">{note}</span>
                        </span>
                      </label>
                    );
                  })}
                </fieldset>
                <div>
                  <label htmlFor="fee" className="font-medium text-slate-700">
                    {online ? "Your college gets, per squad (₹)" : "Fee per squad (₹)"}
                  </label>
                  <input
                    id="fee"
                    type="number"
                    required
                    min={1}
                    max={MAX_FEE_RUPEES}
                    step={1}
                    value={fee || ""}
                    onChange={(e) => setFee(Number(e.target.value))}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-slate-900 focus:outline-none focus:border-blue-600"
                  />
                  {online && onlinePrice > 0 && (
                    <p className="mt-2 text-sm text-slate-700">
                      Squads see one price, <strong>₹{onlinePrice}</strong>. It covers the payment charge of {ONLINE_CHARGE_PERCENT}% plus 18% GST on that charge.
                    </p>
                  )}
                </div>
                {missingPayee ? (
                  <p role="alert" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
                    {online && !payees?.onlineAvailable
                      ? "Online payment is not available on Feztra yet. Choose your UPI ID."
                      : `${online ? "Connect your Razorpay account" : "Add your UPI ID"} under Payments first. Only the organiser can do that.`}
                  </p>
                ) : (
                  !online && payees && (
                    <p className="text-sm text-slate-600">
                      Squads pay {payees.activeUpi || editingEvent?.upiId || "the active UPI ID"}. Change it under Payments.
                    </p>
                  )
                )}
              </div>
            )}
          </div>

          {/* Rules & Guidelines */}
          <div>
            <label className="font-semibold text-slate-700">
              Rules, one per line
            </label>
            <textarea
              rows={3}
              value={rulesText}
              onChange={(e) => setRulesText(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
            />
          </div>

          <EventExtras value={extras} startDate={startDate} onChange={setExtras} />

          {/* Organizer-Configured Submission Phases */}
          <div className="rounded-2xl border border-slate-200 bg-blue-50/40 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="font-semibold tracking-tight text-base text-slate-900">
                  Submission phases ({phases.length})
                </h3>
                <p className="text-sm text-slate-600">
                  What squads hand in, and when.
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  setPhases((prev) => [
                    ...prev,
                    {
                      id: `phase-${Date.now()}-${prev.length + 1}`,
                      order: prev.length + 1,
                      title: `Phase ${prev.length + 1}`,
                      instructions: "",
                      requireGithub: true,
                      requireDemo: false,
                      requireDeck: false,
                    },
                  ])
                }
                className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-700 transition"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add phase</span>
              </button>
            </div>

            {phases.length > 0 && (
              <div className="space-y-2.5">
                {phases.map((p, idx) => (
                  <div
                    key={p.id}
                    className="rounded-xl border border-slate-200 bg-white p-3 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-blue-700">
                        Phase {idx + 1}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setPhases((prev) => prev.filter((item) => item.id !== p.id))
                        }
                        aria-label={`Remove phase ${idx + 1}`}
                        className="text-slate-500 hover:text-rose-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <input
                      type="text"
                      placeholder="Phase name, such as Idea pitch"
                      value={p.title}
                      onChange={(e) =>
                        setPhases((prev) =>
                          prev.map((item) =>
                            item.id === p.id ? { ...item, title: e.target.value } : item
                          )
                        )
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
                    />
                    <textarea
                      rows={2}
                      placeholder="What squads should do and send"
                      value={p.instructions}
                      onChange={(e) =>
                        setPhases((prev) =>
                          prev.map((item) =>
                            item.id === p.id
                              ? { ...item, instructions: e.target.value }
                              : item
                          )
                        )
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
                    />
                  </div>
                ))}
              </div>
            )}
          </div>

          {problem && <p role="alert" className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-800">{problem}</p>}
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 px-4 py-2 font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-50 transition"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-xl bg-slate-900 px-5 py-2 text-sm font-semibold text-white hover:bg-slate-700 transition "
            >
              {isEditMode ? "Save changes" : "Create event"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
