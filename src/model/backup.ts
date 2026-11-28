import { bothModes, DATA_VERSION, defaultSettings, fullBodyPreset, newId } from "./presets";
import type {
  AppData, Exercise, IncrementRule, LoggedExercise, LoggedSet, Plan, PlanDay, PlanMode, SetSpec, Settings, WorkoutLog,
} from "./types";

type BackupExercise = Omit<Exercise, "schemes"> & { schemes: Partial<Exercise["schemes"]> };

function readObject(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) throw new Error("Expected an object");
  return value as Record<string, unknown>;
}

function readList<T>(value: unknown, readItem: (item: unknown, index: number) => T): T[] {
  if (!Array.isArray(value)) throw new Error("Expected an array");
  return value.map(readItem);
}

function readString(value: unknown): string {
  if (typeof value !== "string") throw new Error("Expected text");
  return value;
}

function readNullableString(value: unknown): string | null {
  return value === null ? null : readString(value);
}

function readNumber(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new Error("Expected a finite number");
  return value;
}

function readBoolean(value: unknown): boolean {
  if (typeof value !== "boolean") throw new Error("Expected true or false");
  return value;
}

function readMode(value: unknown): PlanMode {
  if (value !== "fixed" && value !== "perSet") throw new Error("Unrecognized logging style");
  return value;
}

function readRule(value: unknown, defaults?: IncrementRule): IncrementRule {
  const rule = readObject(value);
  return {
    enabled: readBoolean(rule.enabled ?? defaults?.enabled),
    step: readNumber(rule.step ?? defaults?.step),
    targetReps: readNumber(rule.targetReps ?? defaults?.targetReps),
  };
}

function readSettings(value: unknown): Settings {
  const defaults = defaultSettings();
  const input = readObject(value ?? {});
  const unit = input.unit ?? defaults.unit;
  if (unit !== "kg" && unit !== "lbs") throw new Error("Unrecognized weight unit");
  return {
    unit,
    defaultSets: readNumber(input.defaultSets ?? defaults.defaultSets),
    defaultReps: readNumber(input.defaultReps ?? defaults.defaultReps),
    defaultRestSec: readNumber(input.defaultRestSec ?? defaults.defaultRestSec),
    increment: readRule(input.increment ?? {}, defaults.increment),
  };
}

function readSetSpec(value: unknown): SetSpec {
  const set = readObject(value);
  return {
    reps: readNumber(set.reps),
    weight: readNumber(set.weight),
    ...(set.maxReps === undefined ? {} : { maxReps: readNumber(set.maxReps) }),
  };
}

function readSchemes(exercise: Record<string, unknown>, version: number): BackupExercise["schemes"] {
  if (version === 1) return bothModes(readList(exercise.sets ?? [], readSetSpec));
  const input = readObject(exercise.schemes ?? {});
  return {
    fixed: input.fixed == null ? undefined : readList(input.fixed, readSetSpec),
    perSet: input.perSet == null ? undefined : readList(input.perSet, readSetSpec),
  };
}

function readExercise(value: unknown, version: number, settings: Settings): BackupExercise {
  const exercise = readObject(value);
  return {
    id: exercise.id == null ? newId() : readString(exercise.id),
    name: readString(exercise.name ?? "Exercise"),
    bodyweight: readBoolean(exercise.bodyweight ?? false),
    schemes: readSchemes(exercise, version),
    restSec: readNumber(exercise.restSec ?? settings.defaultRestSec),
    increment: exercise.increment == null ? null : readRule(exercise.increment),
    incrementLastSetOnly: readBoolean(exercise.incrementLastSetOnly ?? false),
  };
}

/** Gives Full body A/B/C exercises from older backups their preset rep ranges if their Same weight sets lack one. */
function migrateFullBodyRepRanges(exercises: BackupExercise[], plans: Plan[]): void {
  const preset = fullBodyPreset();
  const ranges = new Map(preset.exercises.map((exercise) => [exercise.name.toLowerCase(), exercise.schemes.fixed[0]]));
  const fullBodyPlans = plans.filter((plan) => plan.name === preset.plan.name);
  const exerciseIds = new Set(fullBodyPlans.flatMap((plan) => plan.days.flatMap((day) => day.slots.flat())));
  for (const exercise of exercises) {
    if (!exerciseIds.has(exercise.id)) continue;
    const range = ranges.get(exercise.name.toLowerCase());
    const sets = exercise.schemes.fixed;
    if (!sets || range?.maxReps === undefined || sets.some((set) => set.maxReps !== undefined)) continue;
    for (const set of sets) {
      set.reps = range.reps;
      set.maxReps = range.maxReps;
    }
  }
}

function readDay(value: unknown, version: number): PlanDay {
  const day = readObject(value);
  return {
    id: readString(day.id),
    name: readString(day.name),
    slots: version < 4
      ? readList(day.exerciseIds ?? [], (id) => [readString(id)])
      : readList(day.slots, (slot) => readList(slot, readString)),
  };
}

function readPlan(value: unknown, version: number): Plan {
  const plan = readObject(value);
  return {
    id: plan.id == null ? newId() : readString(plan.id),
    name: readString(plan.name ?? "Plan"),
    mode: readMode(plan.mode ?? "fixed"),
    days: readList(plan.days ?? [], (day) => readDay(day, version)),
  };
}

function readPlanIndex(value: unknown): number | null {
  if (value === null) return null;
  const index = readNumber(value);
  if (!Number.isSafeInteger(index) || index < 0) throw new Error("Invalid planned set index");
  return index;
}

function readLoggedSet(value: unknown, version: number, index: number): LoggedSet {
  const set = readObject(value);
  const targetReps = readNumber(set.targetReps);
  const weight = readNumber(set.weight);
  if (version < 3) {
    const done = set.reps !== null;
    return { targetReps, weight, reps: done ? readNumber(set.reps) : targetReps, done, planIndex: index };
  }
  return {
    targetReps,
    weight,
    reps: readNumber(set.reps),
    done: readBoolean(set.done),
    planIndex: readPlanIndex(set.planIndex),
    ...(set.minReps === undefined ? {} : { minReps: readNumber(set.minReps) }),
  };
}

function readLoggedExercise(value: unknown, version: number): LoggedExercise {
  const exercise = readObject(value);
  return {
    exerciseId: readString(exercise.exerciseId),
    name: readString(exercise.name),
    bodyweight: readBoolean(exercise.bodyweight),
    sets: readList(exercise.sets, (set, index) => readLoggedSet(set, version, index)),
    ...(exercise.group === undefined ? {} : { group: readList(exercise.group, readString) }),
  };
}

function readWorkout(value: unknown, version: number): WorkoutLog {
  const workout = readObject(value);
  return {
    id: readString(workout.id),
    planId: readString(workout.planId),
    planName: readString(workout.planName),
    mode: readMode(workout.mode),
    dayId: readString(workout.dayId),
    dayName: readString(workout.dayName),
    startedAt: readNumber(workout.startedAt),
    finishedAt: workout.finishedAt === null ? null : readNumber(workout.finishedAt),
    exercises: readList(workout.exercises, (exercise) => readLoggedExercise(exercise, version)),
  };
}

/** Reads saved data or a backup, upgrades older versions and fills in omitted fields that have defaults. */
export function readBackup(json: string): AppData {
  const input = readObject(JSON.parse(json));
  const version = readNumber(input.version);
  if (!Number.isInteger(version) || version < 1) throw new Error("Invalid backup version");
  if (version > DATA_VERSION) throw new Error(`Data version ${version} is newer than this app`);

  const settings = readSettings(input.settings);
  const plans = readList(input.plans, (plan) => readPlan(plan, version));
  const exercises = readList(input.exercises, (exercise) => readExercise(exercise, version, settings));
  if (version < 5) migrateFullBodyRepRanges(exercises, plans);
  return {
    version: DATA_VERSION,
    settings,
    exercises: exercises.map((exercise) => {
      const { fixed, perSet } = exercise.schemes;
      return {
        ...exercise,
        schemes: { fixed: fixed ?? structuredClone(perSet ?? []), perSet: perSet ?? structuredClone(fixed ?? []) },
      };
    }),
    plans,
    defaultPlanId: input.defaultPlanId === undefined ? plans[0]?.id ?? null : readNullableString(input.defaultPlanId),
    history: input.history === undefined ? [] : readList(input.history, (workout) => readWorkout(workout, version)),
    activeWorkout: input.activeWorkout == null ? null : readWorkout(input.activeWorkout, version),
  };
}
