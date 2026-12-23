"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useReducedMotion } from "framer-motion";

export const DESKS = ["Gate", "Lunch", "Swag kit", "Judging", "Certificate"] as const;
export type Desk = (typeof DESKS)[number];

/** What the end of the headline says while each desk scans the pass. */
const WORDS: Record<Desk, string> = {
  Gate: "gate",
  Lunch: "lunch desk",
  "Swag kit": "swag table",
  Judging: "judging",
  Certificate: "whole fest",
};
const RESULT: Record<Desk, string> = {
  Gate: "All 4 members marked present.",
  Lunch: "Lunch given to the squad.",
  "Swag kit": "Swag kit handed over.",
  Judging: "Marks saved for the squad.",
  Certificate: "4 certificates ready.",
};
const REST = "whole fest";

/** One run of the pass through every desk on page load. Any click takes over from it. */
export function useFestRun() {
  const still = useReducedMotion();
  const [stamped, setStamped] = useState<Desk[]>([]);
  const [word, setWord] = useState(REST);
  const [message, setMessage] = useState("Choose a desk to scan the pass.");
  const [refused, setRefused] = useState(false);
  const [scans, setScans] = useState(0);
  const timers = useRef<number[]>([]);

  const stop = useCallback(() => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
  }, []);

  useEffect(() => {
    if (still) return;
    timers.current = DESKS.map((desk, i) =>
      window.setTimeout(() => {
        setStamped(DESKS.slice(0, i + 1));
        setWord(WORDS[desk]);
        setMessage(RESULT[desk]);
        setScans((n) => n + 1);
      }, 1100 + i * 1000)
    );
    return stop;
  }, [still, stop]);

  const scan = (desk: Desk) => {
    stop();
    setWord(REST);
    setScans((n) => n + 1);
    if (stamped.includes(desk)) {
      setRefused(true);
      setMessage(`Already used at ${desk.toLowerCase()}. It counts once.`);
      return;
    }
    setRefused(false);
    setStamped((prev) => [...prev, desk]);
    setMessage(RESULT[desk]);
  };

  const reset = () => {
    stop();
    setWord(REST);
    setStamped([]);
    setRefused(false);
    setMessage("Choose a desk to scan the pass.");
  };

  return { stamped, word, message, refused, scans, scan, reset };
}
