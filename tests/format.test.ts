import { describe, expect, it } from "vitest";
import { exerciseSummary, schemeText } from "../src/ui/format";
import { sampleData } from "./fixtures/workout";

describe("exercise summaries", () => {
  it("shows both logging styles only when their sets differ", () => {
    const { squat } = sampleData();
    expect(exerciseSummary(squat, "kg")).toBe("5×5 · 100 kg");
    squat.schemes.perSet = [{ reps: 10, weight: 40 }];
    expect(exerciseSummary(squat, "kg")).toBe("5×5 · 100 kg | 1×10 · 40 kg");
  });

  it("shows rep ranges and does not show a weight when there are no sets", () => {
    expect(schemeText([{ reps: 10, maxReps: 15, weight: 60 }], false, "kg")).toBe("1×10–15 · 60 kg");
    expect(schemeText([], false, "kg")).toBe("0 sets");
  });
});
