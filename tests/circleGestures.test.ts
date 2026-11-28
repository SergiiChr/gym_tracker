// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, it, vi } from "vitest";
import { stubWorkoutAnimations } from "./steps/browser";
import { SetCircleSteps } from "./steps/exerciseCard";

beforeEach(() => {
  vi.useFakeTimers();
  stubWorkoutAnimations();
});

afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("set circle taps and holds", () => {
  it("logs target reps on a tap and takes one rep off on each next tap", () => {
    const circle = new SetCircleSteps();
    circle.tap(5);
    circle.tap(4);
    circle.tap(3);
  });

  it("counts a slow press that is still shorter than a hold as a tap", () => {
    new SetCircleSteps().press(500, 5);
  });

  it("resets a logged set after two seconds, without the release counting as a tap", () => {
    const circle = new SetCircleSteps();
    circle.tap(5);
    circle.tap(4);
    circle.holdToReset(4);
  });

  it("leaves the set as it was when the hold is let go early", () => {
    const circle = new SetCircleSteps();
    circle.tap(5);
    circle.press(1999, 5);
  });

  it("does nothing on a hold over a set not logged yet", () => {
    new SetCircleSteps().press(3600, null);
  });

  it("cancels the hold when the finger moves, so scrolling over a circle doesn't reset it", () => {
    const circle = new SetCircleSteps();
    circle.tap(5);
    circle.press(3600, 5, 20);
  });

  it("keeps the logged reps when a short drag ends inside the circle", () => {
    const circle = new SetCircleSteps();
    circle.tap(5);
    circle.press(120, 5, 12);
  });

  it("cancels the hold when the mouse leaves the circle", () => {
    const circle = new SetCircleSteps();
    circle.tap(5);
    circle.leaveWhileHolding(5);
  });

  it("keeps the set logged when two overlapping touches are both released early", () => {
    const circle = new SetCircleSteps();
    circle.tap(5);
    circle.overlapTouches(5);
  });

  it("takes taps normally right after a hold", () => {
    const circle = new SetCircleSteps();
    circle.tap(5);
    circle.press(3600, null);
    circle.tap(5);
    circle.tap(4);
  });

  it("counts a keyboard click without a pointer press as a tap", () => {
    const circle = new SetCircleSteps();
    circle.press(1500, null);
    circle.keyboardClick(5);
  });
});

describe("countdown once every set is done", () => {
  it("folds the card after the run and the cheer", async () => {
    const circle = new SetCircleSteps();
    circle.tap(5);
    await vi.advanceTimersByTimeAsync(3999);
    circle.expectOpen(true);
    await vi.advanceTimersByTimeAsync(1);
    circle.expectOpen(false);
  });

  it("starts over when reps change during the countdown", async () => {
    const circle = new SetCircleSteps();
    circle.tap(5);
    await vi.advanceTimersByTimeAsync(1500);
    circle.tap(4);
    await vi.advanceTimersByTimeAsync(3999);
    circle.expectOpen(true);
    await vi.advanceTimersByTimeAsync(1);
    circle.expectOpen(false);
  });

  it("keeps the card open when a set is reset", async () => {
    const circle = new SetCircleSteps();
    circle.tap(5);
    circle.press(3600, null);
    await vi.advanceTimersByTimeAsync(8000);
    circle.expectOpen(true);
  });

  it("keeps running after the card is moved", async () => {
    const circle = new SetCircleSteps();
    circle.tap(5);
    circle.moveCard();
    await vi.advanceTimersByTimeAsync(4000);
    circle.expectOpen(false);
  });
});
