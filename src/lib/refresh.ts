/** The screens refresh themselves this often. Every refresh uses the free hosting allowance. */
export const DASHBOARD_REFRESH_MS = 10_000;
export const STUDENT_REFRESH_MS = 30_000;
/** What a college publishes changes rarely, so students ask for it less often. */
export const PORTAL_EVERY = 4;

const IDLE_AFTER_MS = 5 * 60_000;
/** For screens that may slow down: when nobody touches one, only every sixth refresh happens. */
const IDLE_EVERY = 6;

/**
 * Runs `work` again and again while the page is visible, and at once when someone returns to it.
 * `turn` counts the refreshes. It is 0 when the person has just come back.
 */
export function keepFresh(
  work: (turn: number) => unknown,
  everyMs: number,
  { slowsWhenIdle = false } = {}
): () => void {
  let touchedAt = Date.now();
  let ranAt = Date.now();
  let turn = 0;
  let skipped = 0;
  const run = () => {
    ranAt = Date.now();
    void work(turn);
  };
  const touch = () => {
    touchedAt = Date.now();
  };
  const onTimer = () => {
    if (document.visibilityState !== "visible") return;
    if (slowsWhenIdle && Date.now() - touchedAt > IDLE_AFTER_MS && ++skipped % IDLE_EVERY !== 0) return;
    turn += 1;
    run();
  };
  const onReturn = () => {
    if (document.visibilityState !== "visible") return;
    touch();
    // Focus and visibility often fire together. One refresh is enough.
    if (Date.now() - ranAt < 2000) return;
    turn = 0;
    run();
  };
  // Phones that open the page at the same moment do not all ask at the same moment again.
  const timer = window.setInterval(onTimer, everyMs * (0.9 + Math.random() * 0.2));
  const touches = ["pointerdown", "keydown", "scroll"] as const;
  for (const name of touches) window.addEventListener(name, touch, { passive: true, capture: true });
  window.addEventListener("focus", onReturn);
  document.addEventListener("visibilitychange", onReturn);
  return () => {
    window.clearInterval(timer);
    for (const name of touches) window.removeEventListener(name, touch, { capture: true });
    window.removeEventListener("focus", onReturn);
    document.removeEventListener("visibilitychange", onReturn);
  };
}
