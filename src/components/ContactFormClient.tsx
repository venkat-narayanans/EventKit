"use client";

import React, { useState } from "react";
import { Send, CheckCircle2, AlertCircle, Building, Mail, User, MessageSquare } from "lucide-react";

export const ContactFormClient: React.FC = () => {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [institution, setInstitution] = useState("");
  const [subject, setSubject] = useState("Institutional License / Campus Pro Inquiry");
  const [message, setMessage] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<{ ticketRef: string; message: string } | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsSubmitting(true);

    try {
      const res = await fetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email, institution, subject, message }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.error || "Could not submit inquiry. Please verify your inputs.");
        return;
      }
      setReceipt({ ticketRef: data.ticketRef, message: data.message });
      setName("");
      setEmail("");
      setInstitution("");
      setMessage("");
    } catch {
      setError("Network error while sending message. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  if (receipt) {
    return (
      <div className="rounded-3xl border border-emerald-200 bg-emerald-50/70 p-8 text-center space-y-3">
        <div className="mx-auto h-12 w-12 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center">
          <CheckCircle2 className="h-6 w-6" />
        </div>
        <h2 className="font-fortnite text-2xl text-emerald-950 uppercase">
          Message Received
        </h2>
        <p className="text-xs sm:text-sm text-emerald-800 max-w-md mx-auto">
          {receipt.message}
        </p>
        <div className="inline-block rounded-full bg-white border border-emerald-200 px-3 py-1 font-mono text-xs font-bold text-emerald-700">
          Reference: {receipt.ticketRef}
        </div>
        <div className="pt-2">
          <button
            type="button"
            onClick={() => setReceipt(null)}
            className="text-xs font-bold text-blue-600 hover:underline"
          >
            Send Another Message
          </button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4 text-xs">
      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-rose-700 font-medium flex items-center gap-2">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-1">
          <label htmlFor="contact-name" className="text-slate-700 font-semibold flex items-center gap-1.5">
            <User className="h-3.5 w-3.5 text-blue-600" />
            <span>Full Name *</span>
          </label>
          <input
            id="contact-name"
            type="text"
            required
            placeholder="e.g. Dr. Ramesh Iyer"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-blue-600 focus:outline-none"
          />
        </div>

        <div className="space-y-1">
          <label htmlFor="contact-email" className="text-slate-700 font-semibold flex items-center gap-1.5">
            <Mail className="h-3.5 w-3.5 text-blue-600" />
            <span>Official Email *</span>
          </label>
          <input
            id="contact-email"
            type="email"
            required
            placeholder="coordinator@college.edu"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-blue-600 focus:outline-none"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-1">
          <label htmlFor="contact-inst" className="text-slate-700 font-semibold flex items-center gap-1.5">
            <Building className="h-3.5 w-3.5 text-blue-600" />
            <span>College / Institution</span>
          </label>
          <input
            id="contact-inst"
            type="text"
            placeholder="e.g. National Institute of Technology"
            value={institution}
            onChange={(e) => setInstitution(e.target.value)}
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-blue-600 focus:outline-none"
          />
        </div>

        <div className="space-y-1">
          <label htmlFor="contact-subject" className="text-slate-700 font-semibold">
            Topic
          </label>
          <select
            id="contact-subject"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-slate-900 focus:bg-white focus:border-blue-600 focus:outline-none"
          >
            <option value="Institutional License / Campus Pro Inquiry">
              Institutional License / Campus Pro Inquiry
            </option>
            <option value="Technical Support & Fest Onboarding">
              Technical Support &amp; Fest Onboarding
            </option>
            <option value="NAAC IQAC Accreditation Formatting">
              NAAC IQAC Accreditation Formatting
            </option>
            <option value="Privacy & Data Request">Privacy &amp; Data Request</option>
          </select>
        </div>
      </div>

      <div className="space-y-1">
        <label htmlFor="contact-message" className="text-slate-700 font-semibold flex items-center gap-1.5">
          <MessageSquare className="h-3.5 w-3.5 text-blue-600" />
          <span>Message *</span>
        </label>
        <textarea
          id="contact-message"
          rows={4}
          required
          minLength={10}
          placeholder="Tell us about your upcoming hackathon or fest timeline, expected squad count, and any custom requirements..."
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-blue-600 focus:outline-none resize-none"
        />
      </div>

      <button
        type="submit"
        disabled={isSubmitting}
        className="w-full rounded-xl bg-blue-600 py-3 text-sm font-bold text-white hover:bg-blue-700 transition shadow-md shadow-blue-600/25 flex items-center justify-center gap-2 disabled:opacity-60"
      >
        <Send className="h-4 w-4" />
        <span>{isSubmitting ? "Sending..." : "Send Message"}</span>
      </button>
    </form>
  );
};
