// @vitest-environment happy-dom
import { afterEach, describe, it } from "vitest";
import { PlanScreenSteps } from "./steps/planScreen";

afterEach(() => document.body.replaceChildren());

describe("plan screen", () => {
  it("shows the first plan as the default when no default is set", () => {
    const plans = new PlanScreenSteps();
    plans.openPlan("Plan");
    plans.expectDefaultSwitch(true);
    plans.openPlan("Other plan");
    plans.expectDefaultSwitch(false);
  });
});
