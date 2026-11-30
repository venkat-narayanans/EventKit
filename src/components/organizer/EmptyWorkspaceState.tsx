"use client";

import React from "react";
import { useStore } from "@/lib/store";
import { Layers, Plus } from "lucide-react";

interface EmptyWorkspaceStateProps {
  title: string;
  description: string;
  onCreateEvent?: () => void;
}

export const EmptyWorkspaceState: React.FC<EmptyWorkspaceStateProps> = ({
  title,
  description,
  onCreateEvent,
}) => {
  const { setActiveSection } = useStore();

  return (
    <div className="rounded-3xl border border-blue-100 bg-white p-10 sm:p-14 text-center space-y-4 shadow-sm max-w-2xl mx-auto my-8">
      <div className="mx-auto h-12 w-12 rounded-2xl bg-blue-50 border border-blue-100 flex items-center justify-center text-blue-600">
        <Layers className="h-6 w-6" />
      </div>
      <h3 className="font-fortnite text-2xl sm:text-3xl text-blue-950 uppercase tracking-wide">
        {title}
      </h3>
      <p className="text-xs sm:text-sm text-slate-500 max-w-md mx-auto leading-relaxed">
        {description}
      </p>
      <div className="pt-2 flex flex-wrap items-center justify-center gap-2.5">
        <button
          onClick={() => (onCreateEvent ? onCreateEvent() : setActiveSection("events"))}
          className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-5 py-2.5 font-fortnite text-sm tracking-wide text-white hover:bg-blue-700 transition shadow-sm"
        >
          <Plus className="h-4 w-4" />
          <span>{onCreateEvent ? "CREATE FIRST EVENT" : "GO TO EVENTS & ROSTER"}</span>
        </button>
      </div>
    </div>
  );
};
