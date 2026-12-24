"use client";

import React, { useEffect, useState } from "react";
import { askServer, useStore } from "@/lib/store";
import { Sheet } from "./Sheet";
import { Notice, pbtn, pfield } from "./ui";

interface JoinSheetProps {
  code: string;
  onClose: () => void;
  onSignIn: () => void;
  onJoined: (eventId: string) => void;
}

/** Opens from an invite link, or with an empty code to type one. */
export const JoinSheet: React.FC<JoinSheetProps> = ({ code, onClose, onSignIn, onJoined }) => {
  const me = useStore((s) => s.currentParticipant);
  const [typed, setTyped] = useState(code);
  const [wanted, setWanted] = useState(code);
  const [squad, setSquad] = useState<{ teamName: string; eventTitle: string; isFull: boolean } | null>(null);
  const [problem, setProblem] = useState("");
  const [isBusy, setIsBusy] = useState(false);

  useEffect(() => {
    if (!wanted) return;
    let isGone = false;
    void askServer({ action: "readInvite", inviteCode: wanted }, true).then((answer) => {
      if (isGone) return;
      setProblem(answer.ok ? "" : answer.error || "");
      setSquad(answer.ok ? (answer as unknown as typeof squad) : null);
    });
    return () => {
      isGone = true;
    };
  }, [wanted]);

  const join = async () => {
    setIsBusy(true);
    const answer = await askServer({ action: "joinWithInvite", inviteCode: wanted }, true);
    setIsBusy(false);
    if (answer.ok) onJoined(String(answer.eventId));
    else setProblem(answer.error || "");
  };

  return (
    <Sheet title={squad ? `Join ${squad.teamName}` : "Join a squad"} onClose={onClose}>
      <div className="space-y-4">
        {squad ? (
          <>
            <p className="text-base text-slate-700">You are invited to {squad.teamName} for {squad.eventTitle}.</p>
            {squad.isFull && !problem && <Notice>This squad is full now.</Notice>}
            {problem && <Notice tone="bad">{problem}</Notice>}
            {me ? (
              <button type="button" disabled={isBusy || squad.isFull} onClick={() => void join()} className={`${pbtn.primary} w-full`}>
                Join as {me.name}
              </button>
            ) : (
              <button type="button" onClick={onSignIn} className={`${pbtn.primary} w-full`}>Log in to join</button>
            )}
          </>
        ) : (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              setProblem("");
              setWanted(typed.trim().toUpperCase());
            }}
          >
            {problem && <Notice tone="bad">{problem}</Notice>}
            <label className="block text-sm font-semibold text-slate-800">
              Invite code
              <input required autoComplete="off" autoCapitalize="characters" maxLength={40} value={typed} onChange={(e) => setTyped(e.target.value)} className={pfield} />
            </label>
            <button type="submit" className={`${pbtn.primary} w-full`}>Find the squad</button>
          </form>
        )}
      </div>
    </Sheet>
  );
};
