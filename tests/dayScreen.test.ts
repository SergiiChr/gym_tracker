// @vitest-environment happy-dom
import { afterEach, describe, it } from "vitest";
import { DayScreenSteps } from "./steps/dayScreen";

afterEach(() => {
  document.body.replaceChildren();
  location.hash = "";
});

describe("day screen", () => {
  it("removes groups without exercises when the user leaves the day", () => {
    const day = new DayScreenSteps([["squat"], [], ["gone"], ["bench", "gone"]]);
    day.openDay(["Squat", "Bench"]);
    day.goBackToPlan();
    day.expectSavedSlots([["squat"], ["bench", "gone"]]);
  });
});
