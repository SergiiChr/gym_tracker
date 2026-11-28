import { describe, expect, it } from "vitest";
import { newExercise } from "../src/model/presets";
import { addPlannedSet, addSet, applyOrderToDay, createWorkout, cycleReps, finishWorkout, hasUnfinishedSets, isComplete, logExercise, previousSet, removePlannedSet, resetSet, swapExercise } from "../src/services/workout";
import { sampleData } from "./fixtures/workout";

describe("workout", () => {
  it("opens and updates the first exercise when saved entries share its ID", () => {
    const { data, plan, squat } = sampleData();
    data.exercises.push({ ...squat, name: "Other squat", schemes: structuredClone(squat.schemes) });

    const workout = createWorkout(data, plan, plan.days[0]!);
    const logged = workout.exercises[0]!;
    expect(logged.name).toBe("Squat");
    Object.assign(logged.sets[0]!, { done: true, weight: 110 });
    finishWorkout(data, workout);

    expect(createWorkout(data, plan, plan.days[0]!).exercises[0]?.sets[0]?.weight).toBe(110);
  });

  it("prefills sets from the exercise, not yet done", () => {
    const { data, plan } = sampleData();
    const workout = createWorkout(data, plan, plan.days[0]!);
    expect(workout.exercises.map((e) => e.name)).toEqual(["Squat", "Bench"]);
    expect(workout.exercises[0]?.sets[1]).toEqual({ targetReps: 5, reps: 5, weight: 100, done: false, planIndex: 1 });
    expect(hasUnfinishedSets(workout)).toBe(true);
  });

  it("shares exercise progress across days", () => {
    const { data, plan } = sampleData();
    const dayA = createWorkout(data, plan, plan.days[0]!);
    for (const set of dayA.exercises[0]!.sets) set.done = true;
    finishWorkout(data, dayA);
    const dayB = createWorkout(data, plan, plan.days[1]!);
    expect(dayB.exercises[0]?.sets[0]?.weight).toBe(102.5);
  });

  it("keeps logging styles separate", () => {
    const { data, plan, squat } = sampleData();
    const perSetPlan = { ...plan, id: "perSet", mode: "perSet" as const };
    data.plans.push(perSetPlan);
    squat.schemes.perSet = [{ reps: 10, weight: 50 }];

    const perSet = createWorkout(data, perSetPlan, perSetPlan.days[1]!);
    expect(perSet.exercises[0]?.sets).toEqual([{ targetReps: 10, reps: 10, weight: 50, done: false, planIndex: 0 }]);
    Object.assign(perSet.exercises[0]!.sets[0]!, { done: true, weight: 55 });
    finishWorkout(data, perSet);

    expect(squat.schemes.perSet[0]?.weight).toBe(57.5);
    expect(squat.schemes.fixed[0]?.weight).toBe(100);
    expect(previousSet(data, squat.id, "fixed", 0)).toBeUndefined();
    expect(previousSet(data, squat.id, "perSet", 0)?.weight).toBe(55);
  });

  it("logs only completed sets and drops exercises without any", () => {
    const { data, plan } = sampleData();
    const workout = createWorkout(data, plan, plan.days[0]!);
    const [squat] = workout.exercises;
    squat!.sets[0]!.done = true;
    squat!.sets[2]!.done = true;
    data.activeWorkout = workout;
    finishWorkout(data, workout);
    expect(data.activeWorkout).toBeNull();
    expect(data.history[0]).toBe(workout);
    expect(workout.exercises.map((e) => e.name)).toEqual(["Squat"]);
    expect(workout.exercises[0]?.sets.map((s) => s.planIndex)).toEqual([0, 2]);
  });

  it("keeps workout-only set changes out of the plan", () => {
    const { data, plan, squat } = sampleData();
    const workout = createWorkout(data, plan, plan.days[0]!);
    const logged = workout.exercises[0]!;
    logged.sets.reverse();
    logged.sets.splice(0, 1);
    addSet(logged);
    for (const set of logged.sets) Object.assign(set, { done: true, weight: 110 });
    finishWorkout(data, workout);
    expect(squat.schemes.fixed).toHaveLength(5);
    // Planned sets 0-3 were done at 110; planned set 4 was removed, so no increment.
    expect(squat.schemes.fixed.map((s) => s.weight)).toEqual([110, 110, 110, 110, 100]);
    expect(workout.exercises[0]?.sets.at(-1)?.planIndex).toBeNull();
  });

  it("adds a set permanently to the exercise's planned sets", () => {
    const { data, plan, bench } = sampleData();
    bench.schemes.fixed = [{ reps: 6, maxReps: 10, weight: 60 }];
    const logged = createWorkout(data, plan, plan.days[0]!).exercises[1]!;
    addPlannedSet(logged, bench, "fixed");
    expect(bench.schemes.fixed).toEqual([{ reps: 6, maxReps: 10, weight: 60 }, { reps: 6, maxReps: 10, weight: 60 }]);
    expect(logged.sets.map((s) => s.planIndex)).toEqual([0, 1]);
  });

  it("removes a set permanently and moves later planned sets up", () => {
    const { data, plan, squat } = sampleData();
    squat.schemes.fixed.forEach((spec, i) => (spec.weight = i));
    const logged = createWorkout(data, plan, plan.days[0]!).exercises[0]!;
    addSet(logged);
    removePlannedSet(logged, 1, squat, "fixed");
    expect(squat.schemes.fixed.map((s) => s.weight)).toEqual([0, 2, 3, 4]);
    expect(logged.sets.map((s) => s.planIndex)).toEqual([0, 1, 2, 3, null]);
    removePlannedSet(logged, 4, squat, "fixed");
    expect(squat.schemes.fixed).toHaveLength(4);
  });

  it("finds the previous result for the same planned set", () => {
    const { data, plan, squat } = sampleData();
    const workout = createWorkout(data, plan, plan.days[0]!);
    Object.assign(workout.exercises[0]!.sets[1]!, { done: true, reps: 4 });
    finishWorkout(data, workout);
    expect(previousSet(data, squat.id, "fixed", 1)?.reps).toBe(4);
    expect(previousSet(data, squat.id, "fixed", 0)).toBeUndefined();
    expect(previousSet(data, squat.id, "fixed", null)).toBeUndefined();
  });

  it("cycles reps on each circle tap", () => {
    const set = { targetReps: 2, reps: 2, weight: 0, done: false, planIndex: 0 };
    const seen = Array.from({ length: 4 }, () => (cycleReps(set), set.done ? set.reps : "-"));
    expect(seen).toEqual([2, 1, 0, "-"]);
    cycleReps(set);
    cycleReps(set);
    resetSet(set);
    expect(set).toMatchObject({ done: false, reps: 2 });
  });

  it("reports an exercise complete once every set is done", () => {
    const { data, plan } = sampleData();
    const logged = createWorkout(data, plan, plan.days[0]!).exercises[1]!;
    expect(isComplete(logged)).toBe(false);
    logged.sets[0]!.done = true;
    expect(isComplete(logged)).toBe(true);
  });

  it("applies the workout order to the plan day, keeping slots of exercises not in the workout", () => {
    const { data, plan, squat, bench } = sampleData();
    const day = plan.days[0]!;
    day.slots.splice(1, 0, ["other"]);
    const workout = createWorkout(data, plan, day);
    workout.exercises.reverse();
    applyOrderToDay(workout, day);
    expect(day.slots).toEqual([[bench.id], ["other"], [squat.id]]);
  });

  it("shows the first exercise of a group, then the one done last, and saves only the one done", () => {
    const { data, plan, squat, bench } = sampleData();
    const legPress = { ...newExercise(data.settings), name: "Leg Press" };
    data.exercises.push(legPress);
    const day = plan.days[0]!;
    day.slots = [[squat.id, legPress.id], [bench.id]];
    const workout = createWorkout(data, plan, day);
    expect(workout.exercises[0]?.name).toBe("Squat");
    expect(workout.exercises[0]?.group).toEqual([squat.id, legPress.id]);

    workout.exercises[0]!.sets[0]!.done = true;
    const swapped = swapExercise(workout.exercises[0]!, legPress, plan.mode);
    workout.exercises[0] = swapped;
    swapped.sets[0]!.done = true;
    finishWorkout(data, workout);
    expect(data.history[0]?.exercises.map((e) => e.name)).toEqual(["Leg Press"]);
    expect(createWorkout(data, plan, day).exercises[0]?.name).toBe("Leg Press");

    workout.exercises.reverse();
    applyOrderToDay(workout, day);
    expect(day.slots).toEqual([[squat.id, legPress.id], [bench.id]]);
  });

  it("doesn't pick a group exercise that was only added to another workout", () => {
    const { data, plan } = sampleData();
    const hackSquat = { ...newExercise(data.settings), name: "Hack Squat" };
    const legPress = { ...newExercise(data.settings), name: "Leg Press" };
    data.exercises.push(hackSquat, legPress);
    const [dayA, dayB] = plan.days;
    dayB!.slots = [[hackSquat.id, legPress.id]];

    const workout = createWorkout(data, plan, dayA!);
    workout.exercises.push(logExercise(legPress, plan.mode));
    for (const logged of workout.exercises) for (const set of logged.sets) set.done = true;
    finishWorkout(data, workout);

    expect(createWorkout(data, plan, dayB!).exercises.map((e) => e.name)).toEqual(["Hack Squat"]);
  });

  it("starts double progression sets at the top of the range", () => {
    const { data, plan, bench } = sampleData();
    bench.schemes.fixed = [{ reps: 6, maxReps: 10, weight: 60 }];
    const [set] = createWorkout(data, plan, plan.days[0]!).exercises[1]!.sets;
    expect(set).toMatchObject({ targetReps: 10, reps: 10, minReps: 6 });
  });
});
