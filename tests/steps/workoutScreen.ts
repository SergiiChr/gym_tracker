import { expect, vi } from "vitest";
import { MemoryStorage, Store } from "../../src/services/Store";
import { createWorkout } from "../../src/services/workout";
import { App } from "../../src/ui/App";
import { Router } from "../../src/ui/Router";
import { WorkoutScreen } from "../../src/ui/screens/WorkoutScreen";
import { sampleData } from "../fixtures/workout";

export class WorkoutScreenSteps {
  private readonly storage = new MemoryStorage();
  private readonly root = document.createElement("div");
  private readonly router = new Router(this.root);
  private screen: WorkoutScreen | undefined;

  constructor() {
    const { bench, data, plan, squat } = sampleData();
    squat.restSec = 30;
    bench.restSec = 0;
    const press = { ...bench, id: "press", name: "Press" };
    data.exercises.push(press);
    const day = plan.days[0]!;
    day.slots = [[bench.id], [squat.id], [press.id]];
    data.activeWorkout = createWorkout(data, plan, day);
    const store = new Store(this.storage);
    store.data = data;
    store.save();
    document.body.replaceChildren(this.root);
    this.reopenWorkout(["Bench", "Squat", "Press"]);
  }

  reopenWorkout(expectedOrder: string[]): void {
    this.dispose();
    this.screen = new WorkoutScreen(new App(new Store(this.storage), this.router));
    this.root.replaceChildren(this.screen.render());
    expect(this.exerciseOrder(), "exercises in the reopened workout").toEqual(expectedOrder);
  }

  startAnotherWorkout(expectedOrder: string[]): void {
    const store = new Store(this.storage);
    const plan = store.defaultPlan();
    const day = plan?.days[0];
    if (!plan || !day) throw new Error("Can't start another workout without a plan day");
    store.data.activeWorkout = createWorkout(store.data, plan, day);
    store.save();
    this.reopenWorkout(expectedOrder);
  }

  dispose(): void {
    this.screen?.dispose();
  }

  tapSet(exercise: string, set: number): void {
    const circle = this.setCircle(exercise, set);
    circle.click();
    expect(circle.ariaPressed, `${exercise} set ${set} was not logged`).toBe("true");
  }

  expectRestTimer(expectedText: string): void {
    expect(this.restTimer.hidden, "the rest timer was hidden").toBe(false);
    expect(this.restTimer.textContent).toBe(expectedText);
  }

  expectNoRestTimer(): void {
    expect(this.restTimer.hidden, "the earlier rest timer was still visible").toBe(true);
  }

  tapRestTimer(exercise: string, set: number): void {
    const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
    try {
      this.restTimer.click();
      expect(scroll.mock.contexts, "where the rest timer scrolled").toEqual([this.setCircle(exercise, set)]);
    } finally {
      scroll.mockRestore();
    }
  }

  private setCircle(exercise: string, set: number): HTMLButtonElement {
    const circles = this.exerciseCard(exercise).querySelectorAll<HTMLButtonElement>('button[title^="Tap to log reps"]');
    const circle = circles[set - 1];
    if (!circle) throw new Error(`Can't find ${exercise} set ${set}. Found ${circles.length} sets.`);
    return circle;
  }

  dragExerciseDown(exercise: string, end: "pointerup" | "pointercancel", expectedOrder: string[]): void {
    for (const card of this.root.querySelectorAll("details")) {
      Object.defineProperty(card, "offsetHeight", { value: 100, configurable: true });
    }
    const handle = this.exerciseCard(exercise).querySelector('[title="Drag to reorder"]');
    if (!handle) throw new Error(`Can't find the drag handle for ${exercise}`);
    handle.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, clientY: 0 }));
    handle.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientY: 60 }));
    handle.dispatchEvent(new PointerEvent(end, { bubbles: true, clientY: 60 }));
    expect(this.exerciseOrder(), "exercise order after dragging").toEqual(expectedOrder);
  }

  chooseOrderScope(choice: "Not now" | "Save"): void {
    const dialogs = [...document.querySelectorAll("dialog[open]")];
    expect(dialogs.map((dialog) => dialog.querySelector("h2")?.textContent)).toEqual(["Save new order to plan?"]);
    const button = [...dialogs[0]!.querySelectorAll("button")].find((button) => button.textContent === choice);
    if (!button) throw new Error(`Can't find the ${choice} button`);
    button.click();
    expect(document.querySelector("dialog[open]"), "save-order dialog was still open").toBeNull();
  }

  private get restTimer(): HTMLButtonElement {
    const button = this.root.querySelector<HTMLButtonElement>('button[title^="Rest timer"]');
    if (!button) throw new Error("Can't find the rest timer");
    return button;
  }

  private exerciseOrder(): string[] {
    return [...this.root.querySelectorAll("details > summary")].map((summary) => summary.textContent ?? "");
  }

  private exerciseCard(exercise: string): HTMLDetailsElement {
    const card = [...this.root.querySelectorAll("details")].find((card) =>
      card.querySelector("summary")?.textContent === exercise);
    if (!card) throw new Error(`Can't find ${exercise}. Found: ${this.exerciseOrder().join(", ")}`);
    return card;
  }
}
