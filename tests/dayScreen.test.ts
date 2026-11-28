// @vitest-environment happy-dom
import { afterEach, describe, it } from "vitest";
import { DayScreenSteps } from "./steps/dayScreen";

// The address is left as the test set it: the router stays listening, and an address it has no screen for would break it.
afterEach(() => {
  document.body.replaceChildren();
});

describe("day screen", () => {
  it("removes groups without exercises when the user leaves the day", async () => {
    const day = new DayScreenSteps([["squat"], [], ["gone"], ["bench", "gone"]]);
    await day.openDay(["Squat", "Bench"]);
    await day.goBackToPlan();
    day.expectSavedSlots([["squat"], ["bench", "gone"]]);
  });
});
