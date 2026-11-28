import { describe, expect, it } from "vitest";
import { addPresets, bothModes, emptyData, newExercise, presetData } from "../src/model/presets";

describe("presets", () => {
  it("builds My preset with four days and shared ab exercises", () => {
    const data = presetData();
    const plan = data.plans.find((p) => p.name === "My preset")!;
    expect(plan.days.map((d) => d.name)).toEqual(["Chest", "Legs", "Shoulders", "Back"]);
    expect(plan.mode).toBe("perSet");
    const [chest, , shoulders] = plan.days;
    const sitUp = data.exercises.filter((e) => e.name === "Sit Up");
    expect(sitUp).toHaveLength(1);
    expect(chest?.slots).toContainEqual([sitUp[0]?.id]);
    expect(shoulders?.slots).toContainEqual([sitUp[0]?.id]);
    expect(sitUp[0]?.bodyweight).toBe(true);
  });

  it("keeps the logged weights with 12/10/8 targets counted from the last set", () => {
    const data = presetData();
    const sets = new Map(data.exercises.map((exercise) => [
      exercise.name, exercise.schemes.perSet.map((set) => [set.reps, set.weight]),
    ]));
    expect(sets.get("Incline Dumbbell Press")).toEqual([
      [12, 15],
      [12, 22.5],
      [10, 27.5],
      [8, 30],
    ]);
    expect(sets.get("Lateral Raise")).toEqual([
      [12, 5],
      [10, 7.5],
      [8, 10],
    ]);
    expect(sets.get("Barbell Curl")).toEqual([
      [10, 25],
      [8, 35],
    ]);
    expect(sets.get("Back Extension")).toEqual([[8, 15]]);
    expect(sets.get("Ab Crunch Machine")).toEqual([[20, 47.5]]);
    const press = data.exercises.find((e) => e.name === "Incline Dumbbell Press")!;
    expect(press.incrementLastSetOnly).toBe(true);
    expect(press.increment?.targetReps).toBe(10);
  });

  it("keeps My preset weights where other presets use the same exercise", () => {
    const data = presetData();
    const legExtension = data.exercises.filter((e) => e.name === "Leg Extension");
    expect(legExtension).toHaveLength(1);
    expect(legExtension[0]?.schemes.perSet.at(-1)?.weight).toBe(85);
    expect(data.defaultPlanId).toBe(data.plans.find((p) => p.name === "5×5 A/B")?.id);
  });

  it("fills in exercises that were never set up and keeps the ones that were", () => {
    const data = emptyData();
    const blank = { ...newExercise(data.settings), name: "Leg Extension" };
    const used = { ...newExercise(data.settings), name: "Hack Squat", schemes: bothModes([{ reps: 8, weight: 100 }]) };
    data.exercises.push(blank, used);
    addPresets(data);
    expect(blank.schemes.perSet.at(-1)?.weight).toBe(85);
    expect(used.schemes.perSet).toEqual([{ reps: 8, weight: 100 }]);
  });

  it("builds Full body A/B/C with double progression and exercise groups", () => {
    const data = presetData();
    const plan = data.plans.find((p) => p.name === "Full body A/B/C")!;
    const exerciseNames = new Map(data.exercises.map((exercise) => [exercise.id, exercise.name]));
    expect(plan.mode).toBe("fixed");
    expect(plan.days.map((d) => d.slots.length)).toEqual([7, 8, 9]);
    expect(plan.days[2]?.slots[0]?.map((id) => exerciseNames.get(id))).toEqual(["Hack Squat", "Leg Press"]);
    expect(plan.days[2]?.slots[2]?.map((id) => exerciseNames.get(id))).toEqual(["Weighted Pull-up", "Lat Pulldown"]);
    // Shared with My preset: keeps its weights there and gets the range for Same weight at its heaviest weight.
    const press = data.exercises.find((e) => e.name === "Incline Dumbbell Press")!;
    expect(press.schemes.fixed).toEqual(Array.from({ length: 3 }, () => ({ reps: 6, maxReps: 10, weight: 30 })));
    expect(press.schemes.perSet.at(-1)).toEqual({ reps: 8, weight: 30 });
    expect(data.exercises.filter((e) => e.name === "Hack Squat")).toHaveLength(1);
  });

  it("renames old exercise names when presets are added", () => {
    const data = emptyData();
    data.exercises.push({ ...newExercise(data.settings), name: "Weighted Pull Ups" });
    addPresets(data);
    expect(data.exercises.filter((e) => e.name.startsWith("Weighted Pull"))).toHaveLength(1);
    expect(data.exercises[0]?.name).toBe("Weighted Pull-up");
  });
});
