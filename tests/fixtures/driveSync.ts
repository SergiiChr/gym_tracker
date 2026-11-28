import { emptyData } from "../../src/model/presets";
import type { AppData, Exercise, WorkoutLog } from "../../src/model/types";

/** Data with one plan, "Training plan", of one empty day, "Day A". */
export function cloudData(): AppData {
  return {
    ...emptyData(),
    plans: [{ id: "plan", name: "Training plan", mode: "fixed", days: [{ id: "day", name: "Day A", slots: [] }] }],
    defaultPlanId: "plan",
  };
}

/** A finished "Day A" workout started at `time`, with one set of Squat when `weight` is given. */
export function workoutLog(id: string, time: number, weight?: number): WorkoutLog {
  return {
    id, planId: "plan", planName: "Training plan", dayId: "day", dayName: "Day A", mode: "fixed",
    startedAt: time, finishedAt: time + 1,
    exercises: weight === undefined ? [] : [{
      exerciseId: "squat", name: "Squat", bodyweight: false,
      sets: [{ reps: 5, targetReps: 5, weight, done: true, planIndex: 0 }],
    }],
  };
}

/** Squat with one set of 5 reps at `weight` in both logging styles. */
export function squat(weight: number, step = 2.5): Exercise {
  return {
    id: "squat", name: "Squat", bodyweight: false, restSec: 180,
    schemes: { fixed: [{ reps: 5, weight }], perSet: [{ reps: 5, weight }] },
    increment: { enabled: true, step, targetReps: 5 }, incrementLastSetOnly: false,
  };
}
