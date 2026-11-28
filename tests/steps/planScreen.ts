import { expect } from "vitest";
import { MemoryStorage, Store } from "../../src/services/Store";
import { App } from "../../src/ui/App";
import { Router } from "../../src/ui/Router";
import { PlanEditScreen } from "../../src/ui/screens/PlanEditScreen";
import { sampleData } from "../fixtures/workout";

/** The plan editor over the sample "Plan" and a second plan, "Other plan", with no default plan set. */
export class PlanScreenSteps {
  private readonly root = document.createElement("div");
  private readonly store = new Store(new MemoryStorage());

  constructor() {
    const { data, plan } = sampleData();
    data.plans.push({ ...structuredClone(plan), id: "other", name: "Other plan" });
    data.defaultPlanId = null;
    this.store.data = data;
    document.body.replaceChildren(this.root);
  }

  openPlan(name: string): void {
    const plan = this.store.data.plans.find((candidate) => candidate.name === name);
    if (!plan) throw new Error(`Can't find the plan ${name}`);
    const screen = new PlanEditScreen(new App(this.store, new Router(this.root)), plan.id);
    this.root.replaceChildren(screen.render());
    const nameInput = this.field("Name");
    expect(nameInput.value, "the plan that was opened").toBe(name);
  }

  expectDefaultSwitch(on: boolean): void {
    expect(this.field("Default plan").checked, "whether the Default plan switch is on").toBe(on);
  }

  private field(label: string): HTMLInputElement {
    const row = [...this.root.querySelectorAll("label")].find((candidate) =>
      candidate.querySelector(".row-title")?.textContent === label);
    const input = row?.querySelector("input");
    if (!input) throw new Error(`Can't find the ${label} field`);
    return input;
  }
}
