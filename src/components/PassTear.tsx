import React from "react";

/** The dashed tear line of a pass, with a punched notch on each edge. `page` is the colour behind the pass. */
export const PassTear: React.FC<{ page: string }> = ({ page }) => (
  <div className="relative" aria-hidden="true">
    <div className="mx-6 border-t-2 border-dashed border-slate-300" />
    <span className={`absolute -left-3 top-1/2 h-6 w-6 -translate-y-1/2 rounded-full ${page}`} />
    <span className={`absolute -right-3 top-1/2 h-6 w-6 -translate-y-1/2 rounded-full ${page}`} />
  </div>
);
