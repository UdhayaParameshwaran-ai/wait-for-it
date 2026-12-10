import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createIdleTimer } from "./idle-timer";

const MINUTE = 60_000;

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("createIdleTimer", () => {
  it("fires once after the idle time with no activity", () => {
    const onIdle = vi.fn();
    const timer = createIdleTimer(15 * MINUTE, onIdle);
    vi.advanceTimersByTime(15 * MINUTE - 1);
    expect(onIdle).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onIdle).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(60 * MINUTE);
    expect(onIdle).toHaveBeenCalledTimes(1);
    timer.stop();
  });

  it("starts the wait again on activity", () => {
    const onIdle = vi.fn();
    const timer = createIdleTimer(15 * MINUTE, onIdle);
    vi.advanceTimersByTime(14 * MINUTE);
    timer.activity();
    vi.advanceTimersByTime(14 * MINUTE);
    expect(onIdle).not.toHaveBeenCalled();
    vi.advanceTimersByTime(MINUTE);
    expect(onIdle).toHaveBeenCalledTimes(1);
    timer.stop();
  });

  it("does nothing once stopped", () => {
    const onIdle = vi.fn();
    createIdleTimer(MINUTE, onIdle).stop();
    vi.advanceTimersByTime(10 * MINUTE);
    expect(onIdle).not.toHaveBeenCalled();
  });
});
