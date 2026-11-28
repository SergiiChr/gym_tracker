import { bothModes, emptyData, newExercise } from "../../src/model/presets";
import type { AppData, Exercise, LoggedExercise, Plan } from "../../src/model/types";

/** Data with one fixed-mode plan of two days sharing a "Squat" exercise. */
export function sampleData(): { data: AppData; squat: Exercise; bench: Exercise; plan: Plan } {
  const data = emptyData();
  const squat: Exercise = { ...newExercise(data.settings), id: "squat", name: "Squat", schemes: bothModes(Array.from({ length: 5 }, () => ({ reps: 5, weight: 100 }))) };
  const bench: Exercise = { ...newExercise(data.settings), id: "bench", name: "Bench", schemes: bothModes([{ reps: 5, weight: 60 }]) };
  const plan: Plan = {
    id: "plan",
    name: "Plan",
    mode: "fixed",
    days: [
      { id: "a", name: "A", slots: [[squat.id], [bench.id]] },
      { id: "b", name: "B", slots: [[squat.id]] },
    ],
  };
  data.exercises.push(squat, bench);
  data.plans.push(plan);
  data.defaultPlanId = plan.id;
  return { data, squat, bench, plan };
}

/** Completed sets for Squat, with null marking an unfinished planned set. */
export function squatResult(reps: (number | null)[], weight = 100): LoggedExercise {
  return {
    exerciseId: "squat",
    name: "Squat",
    bodyweight: false,
    sets: reps.map((reps, planIndex) => ({ targetReps: 5, reps: reps ?? 5, weight, done: reps !== null, planIndex })),
  };
}
