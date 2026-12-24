import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { keepFresh } from "../refresh";

describe("Screens that refresh themselves", () => {
  let hidden = false;
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    hidden = false;
    vi.spyOn(document, "visibilityState", "get").mockImplementation(() => (hidden ? "hidden" : "visible"));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("stops while hidden and refreshes once when the person comes back", () => {
    const work = vi.fn();
    const stop = keepFresh(work, 10_000);
    vi.advanceTimersByTime(30_000);
    expect(work.mock.calls).toEqual([[1], [2], [3]]);
    hidden = true;
    vi.advanceTimersByTime(60_000);
    expect(work).toHaveBeenCalledTimes(3);
    hidden = false;
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("focus"));
    expect(work.mock.calls.slice(3)).toEqual([[0]]);
    stop();
    vi.advanceTimersByTime(60_000);
    expect(work).toHaveBeenCalledTimes(4);
  });

  it("slows down only where asked, and only until someone touches the screen", () => {
    const steady = vi.fn();
    const slowing = vi.fn();
    const stops = [keepFresh(steady, 10_000), keepFresh(slowing, 10_000, { slowsWhenIdle: true })];
    vi.advanceTimersByTime(5 * 60_000);
    expect(slowing).toHaveBeenCalledTimes(30);
    vi.advanceTimersByTime(60_000);
    expect(slowing).toHaveBeenCalledTimes(31);
    window.dispatchEvent(new Event("pointerdown"));
    vi.advanceTimersByTime(60_000);
    expect(slowing).toHaveBeenCalledTimes(37);
    expect(steady).toHaveBeenCalledTimes(42);
    stops.forEach((stop) => stop());
  });
});
