import { expect } from "vitest";
import { MemoryStorage, Store } from "../../src/services/Store";
import { App } from "../../src/ui/App";
import { Router } from "../../src/ui/Router";
import { DayEditScreen } from "../../src/ui/screens/DayEditScreen";
import { PlanEditScreen } from "../../src/ui/screens/PlanEditScreen";
import { sampleData } from "../fixtures/workout";

const PLAN_PATH = "/plans/plan";
const DAY_PATH = `${PLAN_PATH}/days/a`;

/** The editor for day A of the sample plan, whose saved slots are given, inside the app's router. */
export class DayScreenSteps {
  private readonly storage = new MemoryStorage();
  private readonly root = document.createElement("div");
  private readonly router = new Router(this.root);

  constructor(slots: string[][]) {
    const store = new Store(this.storage);
    const { data } = sampleData();
    data.plans[0]!.days[0]!.slots = slots;
    store.data = data;
    store.save();
    const app = new App(new Store(this.storage), this.router);
    this.router
      .add(PLAN_PATH, () => new PlanEditScreen(app, "plan"))
      .add(DAY_PATH, () => new DayEditScreen(app, "plan", "a"));
    document.body.replaceChildren(this.root);
  }

  async openDay(expectedExercises: string[]): Promise<void> {
    await this.show(DAY_PATH);
    const titles = [...this.root.querySelectorAll('[title^="Edit sets"] .row-title')].map((title) => title.textContent);
    expect(titles, "exercises listed in the day").toEqual(expectedExercises);
  }

  async goBackToPlan(): Promise<void> {
    await this.show(PLAN_PATH);
    expect(this.root.querySelector(".nav-title")?.textContent, "the screen after going back").toBe("Plan");
  }

  expectSavedSlots(slots: string[][]): void {
    expect(new Store(this.storage).plan("plan")?.days[0]?.slots, "day A's saved slots").toEqual(slots);
  }

  /** Changes the address and waits for the router to show its screen, as it does when the user follows a link. */
  private async show(path: string): Promise<void> {
    const shown = new Promise((resolve) => window.addEventListener("hashchange", resolve, { once: true }));
    this.router.go(path);
    await shown;
  }
}
