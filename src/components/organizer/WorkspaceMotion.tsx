"use client";

import React from "react";
import { MotionConfig } from "framer-motion";

/** One feel for everything that changes place in the workspace. */
export const WorkspaceMotion: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <MotionConfig reducedMotion="user" transition={{ type: "spring", duration: 0.45, bounce: 0 }}>
    {children}
  </MotionConfig>
);
