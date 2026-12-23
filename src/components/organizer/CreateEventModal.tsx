"use client";

import React, { useEffect, useState } from "react";
import { useStore } from "@/lib/store";
import { Event, EventCategory, EventPhase } from "@/types";
import { DEFAULT_CHARGE_PERCENT, MAX_FEE_RUPEES, squadPrice } from "@/lib/teamFee";
import { usePayouts } from "./usePayouts";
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
  const [venue, setVenue] = useState("Main Seminar Hall");
  const [startDate, setStartDate] = useState(() => dateFromToday(30, "09:00"));
  const [endDate, setEndDate] = useState(() => dateFromToday(31, "18:00"));
  const [registrationDeadline, setRegistrationDeadline] = useState(() => dateFromToday(29, "23:59"));
  const [isPaid, setIsPaid] = useState(false);
  const [ticketPrice, setTicketPrice] = useState(0);
  const [upiId, setUpiId] = useState("");
  /** Null until the organiser picks one: online when a payment account is connected. */
  const [feeMethod, setFeeMethod] = useState<"upi" | "online" | null>(null);
  const [feeReceives, setFeeReceives] = useState(500);
  const { summary: payouts } = usePayouts(isOpen && isPaid);
  const online = (feeMethod || (payouts?.connected ? "online" : "upi")) === "online";
  const chargePercent = payouts?.chargePercent ?? DEFAULT_CHARGE_PERCENT;
  const onlinePrice = feeReceives >= 1 && feeReceives <= MAX_FEE_RUPEES ? squadPrice(feeReceives, chargePercent) : 0;
  const [maxTeams, setMaxTeams] = useState(40);
  const [teamSizeMin, setTeamSizeMin] = useState(2);
  const [teamSizeMax, setTeamSizeMax] = useState(4);
  const [prizePool, setPrizePool] = useState("₹25,000");
  const [prizeFirst, setPrizeFirst] = useState("Gold Trophy + Cash Award");
  const [prizeSecond, setPrizeSecond] = useState("Silver Trophy");
  const [prizeThird, setPrizeThird] = useState("Bronze Trophy");
  const [rulesText, setRulesText] = useState(DEFAULT_RULES.join("\n"));
  const [phases, setPhases] = useState<EventPhase[]>([]);

  useEffect(() => {
    if (!isOpen) return;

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
      setTicketPrice(editingEvent.ticketPrice);
      setUpiId(editingEvent.upiId || "");
      setFeeMethod(editingEvent.feeMethod || "upi");
      setFeeReceives(editingEvent.feeReceives || editingEvent.ticketPrice || 500);
      setMaxTeams(editingEvent.maxTeams);
      setTeamSizeMin(editingEvent.teamSizeMin);
      setTeamSizeMax(editingEvent.teamSizeMax);
      setPrizePool(editingEvent.prizes.pool);
      setPrizeFirst(editingEvent.prizes.first);
      setPrizeSecond(editingEvent.prizes.second);
      setPrizeThird(editingEvent.prizes.third);
      setRulesText((editingEvent.rules || DEFAULT_RULES).join("\n"));
      setPhases(editingEvent.phases || []);
    } else {
      setTitle("");
      setCategory("hackathon");
      setTagline("");
      setDescription("");
      setVenue("Main Seminar Hall");
      setStartDate(dateFromToday(30, "09:00"));
      setEndDate(dateFromToday(31, "18:00"));
      setRegistrationDeadline(dateFromToday(29, "23:59"));
      setIsPaid(false);
      setTicketPrice(0);
      setUpiId("");
      setFeeMethod(null);
      setFeeReceives(500);
      setMaxTeams(40);
      setTeamSizeMin(2);
      setTeamSizeMax(4);
      setPrizePool("₹25,000");
      setPrizeFirst("Gold Trophy + Cash Award");
      setPrizeSecond("Silver Trophy");
      setPrizeThird("Bronze Trophy");
      setRulesText(DEFAULT_RULES.join("\n"));
      setPhases([]);
    }
  }, [editingEvent, isOpen]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || (isPaid && online && payouts && !payouts.connected)) return;

    const parsedRules = rulesText
      .split(/\r?\n/)
      .map((r) => r.trim())
      .filter((r) => r.length > 0);

    const payload = {
      title: title.trim(),
      category,
      tagline: tagline.trim() || "National college technical competition",
      description: description.trim() || "Open to all college students.",
      accentColor:
        category === "hackathon"
          ? "#3b82f6"
          : category === "robotics"
          ? "#f59e0b"
          : "#10b981",
      venue: venue.trim() || "Main Seminar Hall",
      startDate,
      endDate,
      registrationDeadline: registrationDeadline || startDate,
      teamSizeMin: Number(teamSizeMin),
      teamSizeMax: Math.max(Number(teamSizeMin), Number(teamSizeMax)),
      maxTeams: Number(maxTeams),
      isPaid,
      // With online payment the server works out the price again from feeReceives.
      ticketPrice: !isPaid ? 0 : online ? onlinePrice : Number(ticketPrice),
      upiId: isPaid && !online ? upiId.trim() : undefined,
      feeMethod: isPaid ? (online ? ("online" as const) : ("upi" as const)) : undefined,
      feeReceives: isPaid && online ? Math.round(feeReceives) : undefined,
      prizes: {
        first: prizeFirst.trim() || "Gold Trophy + Cash Award",
        second: prizeSecond.trim() || "Silver Trophy",
        third: prizeThird.trim() || "Bronze Trophy",
        pool: prizePool.trim() || "₹25,000",
      },
      rules: parsedRules.length > 0 ? parsedRules : DEFAULT_RULES,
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
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
              />
            </div>
            <div>
              <label className="font-semibold text-slate-700">Ends</label>
              <input
                type="datetime-local"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
              />
            </div>
            <div>
              <label className="font-semibold text-slate-700">Registration closes</label>
              <input
                type="datetime-local"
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
                min={5}
                max={500}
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
                max={6}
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
              Prizes
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div>
                <label className="font-medium text-slate-700">Total</label>
                <input
                  type="text"
                  value={prizePool}
                  onChange={(e) => setPrizePool(e.target.value)}
                  placeholder="₹55,000"
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="font-medium text-slate-700">First</label>
                <input
                  type="text"
                  value={prizeFirst}
                  onChange={(e) => setPrizeFirst(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="font-medium text-slate-700">Second</label>
                <input
                  type="text"
                  value={prizeSecond}
                  onChange={(e) => setPrizeSecond(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="font-medium text-slate-700">Third</label>
                <input
                  type="text"
                  value={prizeThird}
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
                      ["online", "Online", "UPI apps and cards. Paid squads are confirmed for you."],
                      ["upi", "To your UPI ID", "You check each payment and confirm it yourself."],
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
                {online ? (
                  payouts && !payouts.connected ? (
                    <p role="alert" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
                      Connect your college&apos;s payment account under Payments first.
                    </p>
                  ) : (
                    <div>
                      <label htmlFor="fee-receives" className="font-medium text-slate-700">Your college gets, per squad (₹)</label>
                      <input
                        id="fee-receives"
                        type="number"
                        required
                        min={1}
                        max={MAX_FEE_RUPEES}
                        step={1}
                        value={feeReceives || ""}
                        onChange={(e) => setFeeReceives(Number(e.target.value))}
                        className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-slate-900 focus:outline-none focus:border-blue-600"
                      />
                      {onlinePrice > 0 && (
                        <p className="mt-2 text-sm text-slate-700">
                          Squads see one price, <strong>₹{onlinePrice}</strong>. It covers the payment charge of {chargePercent}% plus 18% GST on that charge.
                        </p>
                      )}
                    </div>
                  )
                ) : (
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="fee-price" className="font-medium text-slate-700">Fee per squad (₹)</label>
                      <input
                        id="fee-price"
                        type="number"
                        min={10}
                        value={ticketPrice}
                        onChange={(e) => setTicketPrice(Number(e.target.value))}
                        className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-slate-900 focus:outline-none focus:border-blue-600"
                      />
                    </div>
                    <div>
                      <label htmlFor="fee-upi" className="font-medium text-slate-700">Your UPI ID</label>
                      <input
                        id="fee-upi"
                        type="text"
                        required
                        value={upiId}
                        onChange={(e) => setUpiId(e.target.value)}
                        placeholder="e.g. acm@sbi"
                        className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-slate-900 focus:outline-none focus:border-blue-600"
                      />
                    </div>
                  </div>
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
