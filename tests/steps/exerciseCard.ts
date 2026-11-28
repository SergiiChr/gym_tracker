import { expect, vi } from "vitest";
import { createWorkout } from "../../src/services/workout";
import { ExerciseCard, type CardHost } from "../../src/ui/components/ExerciseCard";
import { sampleData } from "../fixtures/workout";

const host: CardHost = {
  mode: "fixed",
  unit: "kg",
  step: 2.5,
  previous: () => undefined,
  onSetDone: () => {},
  exercise: () => undefined,
  planDay: () => undefined,
  remove: () => {},
  alternatives: () => [],
  swap: (logged) => logged,
  save: () => {},
};

export class SetCircleSteps {
  private readonly card: HTMLDetailsElement;
  private readonly circle: HTMLButtonElement;

  constructor() {
    const { data, plan } = sampleData();
    const bench = createWorkout(data, plan, plan.days[0]!).exercises[1]!;
    this.card = new ExerciseCard(bench, host).element;
    document.body.replaceChildren(this.card);
    const circle = this.card.querySelector<HTMLButtonElement>('button[title^="Tap to log reps"]');
    if (!circle) throw new Error("Can't find Bench's set circle");
    this.circle = circle;
    this.expectReps(null);
    this.expectOpen(true);
  }

  tap(expectedReps: number | null): void {
    this.press(80, expectedReps);
  }

  /** The browser sends the click after the pointer is released. */
  press(duration: number, expectedReps: number | null, move = 0): void {
    this.circle.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, isPrimary: true }));
    if (move) this.circle.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: move }));
    vi.advanceTimersByTime(duration);
    this.release();
    this.expectReps(expectedReps);
  }

  holdToReset(previousReps: number): void {
    this.circle.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, isPrimary: true }));
    vi.advanceTimersByTime(1999);
    this.expectReps(previousReps);
    vi.advanceTimersByTime(1);
    this.expectReps(null);
    this.release();
    this.expectReps(null);
  }

  leaveWhileHolding(expectedReps: number): void {
    this.circle.dispatchEvent(new PointerEvent("pointerdown", { pointerType: "mouse", isPrimary: true }));
    vi.advanceTimersByTime(1000);
    this.circle.dispatchEvent(new PointerEvent("pointerleave", { pointerType: "mouse" }));
    vi.advanceTimersByTime(2000);
    this.expectReps(expectedReps);
  }

  overlapTouches(expectedReps: number): void {
    const first = { pointerType: "touch", pointerId: 1, isPrimary: true };
    const second = { pointerType: "touch", pointerId: 2 };
    this.circle.dispatchEvent(new PointerEvent("pointerdown", first));
    vi.advanceTimersByTime(100);
    this.circle.dispatchEvent(new PointerEvent("pointerdown", second));
    vi.advanceTimersByTime(800);
    this.circle.dispatchEvent(new PointerEvent("pointerup", first));
    this.circle.dispatchEvent(new PointerEvent("pointerup", second));
    vi.advanceTimersByTime(2000);
    this.expectReps(expectedReps);
  }

  keyboardClick(expectedReps: number): void {
    this.circle.click();
    this.expectReps(expectedReps);
  }

  moveCard(): void {
    const neighbor = document.createElement("div");
    this.card.after(neighbor);
    document.body.append(this.card);
    expect(this.card.previousElementSibling, "the card was not moved past its neighbor").toBe(neighbor);
  }

  expectOpen(open: boolean): void {
    expect(this.card.open, "whether the exercise card is open").toBe(open);
  }

  private release(): void {
    this.circle.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
    this.circle.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  }

  private expectReps(reps: number | null): void {
    expect(this.circle.ariaPressed, "whether the set circle is logged").toBe(String(reps !== null));
    expect(this.circle.textContent, "reps shown on the set circle").toBe(String(reps ?? 5));
  }
}
