import { formatWeight } from "../model/units";
import type { Exercise, PlanMode, SetSpec, Unit } from "../model/types";

export const LOGGING_STYLE_LABELS: Record<PlanMode, string> = {
  fixed: "Same weight",
  perSet: "Weight per set",
};

export const LOGGING_STYLE_OPTIONS = (Object.keys(LOGGING_STYLE_LABELS) as PlanMode[]).map((value) => ({
  value,
  label: LOGGING_STYLE_LABELS[value],
}));

export function formatDate(timestamp: number): string {
  return new Date(timestamp).toLocaleDateString(undefined, {
    weekday: "short",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

/** Reps like "5", or "6–10" for a double progression range. */
export function repsText(min: number, max?: number): string {
  return max === undefined ? String(min) : `${min}–${max}`;
}

/** Compact scheme like "5×5 · 60 kg", "3×6–10 · 30 kg" or "2 sets · 12/8 · 40–60 kg". */
export function schemeText(sets: SetSpec[], bodyweight: boolean, unit: Unit): string {
  if (sets.length === 0) return "0 sets";
  const reps = sets.map((s) => repsText(s.reps, s.maxReps));
  const weights = sets.map((s) => s.weight);
  const sameReps = reps.every((r) => r === reps[0]);
  const scheme = sameReps ? `${reps.length}×${reps[0]}` : `${reps.length} sets · ${reps.join("/")}`;
  if (bodyweight) return `${scheme} · bodyweight`;
  const min = Math.min(...weights);
  const max = Math.max(...weights);
  const load = min === max ? formatWeight(max) : `${formatWeight(min)}–${formatWeight(max)}`;
  return `${scheme} · ${load} ${unit}`;
}

/** Both logging styles, or one when they're still identical. */
export function exerciseSummary(exercise: Exercise, unit: Unit): string {
  const { fixed, perSet } = exercise.schemes;
  const sameWeight = schemeText(fixed, exercise.bodyweight, unit);
  const weightPerSet = schemeText(perSet, exercise.bodyweight, unit);
  return sameWeight === weightPerSet ? sameWeight : `${sameWeight} | ${weightPerSet}`;
}
