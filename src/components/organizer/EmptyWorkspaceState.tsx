"use client";

import React from "react";
import { useStore } from "@/lib/store";
import { btn, Empty } from "./ui";

interface EmptyWorkspaceStateProps {
  title: string;
  description: string;
  onCreateEvent?: () => void;
}

export const EmptyWorkspaceState: React.FC<EmptyWorkspaceStateProps> = ({ title, description, onCreateEvent }) => {
  const { setActiveSection } = useStore();
  return (
    <Empty title={title} text={description}>
      <button
        type="button"
        onClick={() => (onCreateEvent ? onCreateEvent() : setActiveSection("events"))}
        className={btn.primary}
      >
        {onCreateEvent ? "Create event" : "Go to events"}
      </button>
    </Empty>
  );
};
