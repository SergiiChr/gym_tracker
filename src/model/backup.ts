import { bothModes, DATA_VERSION, defaultSettings, fullBodyPreset, newId } from "./presets";
import type {
  AppData, Exercise, IncrementRule, LoggedExercise, LoggedSet, Plan, PlanDay, PlanMode, SetSpec, Settings, Unit, WorkoutLog,
} from "./types";

type BackupExercise = Omit<Exercise, "schemes"> & { schemes: Partial<Exercise["schemes"]> };

const EXERCISE_NAME = "Exercise";
const PLAN_NAME = "Plan";

/** A value that can't be read, named by where it sits in the data, like `plans[0].days[1].name`. */
class ReadError extends Error {}

/**
 * Reads one copy of the data. A strict reader throws on the first value it can't read.
 * A tolerant one notes the problem and uses the field's default, or skips the smallest piece that holds the value.
 */
class Reader {
  readonly problems: string[] = [];

  constructor(
    readonly version: number,
    private readonly tolerant: boolean,
  ) {}

  /** Reads a value that has no default, so a problem drops the piece that holds it. */
  required<T>(where: string, read: () => T): T {
    try {
      return read();
    } catch (error) {
      if (error instanceof ReadError) throw error;
      throw new ReadError(`${where}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /** Reads a value, or in a tolerant reader returns `fallback` when it can't. */
  orDefault<T>(where: string, read: () => T, fallback: T): T {
    return this.recover(where, read, fallback, "Used the default.");
  }

  /** Reads a piece, or in a tolerant reader returns `empty` in its place when it can't. */
  orSkip<T>(where: string, read: () => T, empty: T): T {
    return this.recover(where, read, empty, `Skipped ${where}.`);
  }

  /** Reads each item of a list. A tolerant reader skips the items it can't read. */
  list<T>(where: string, value: unknown, readItem: (item: unknown, where: string, index: number) => T): T[] {
    if (!Array.isArray(value)) throw new ReadError(`${where}: Expected a list`);
    return value.flatMap((item, index) => {
      const at = `${where}[${index}]`;
      return this.orSkip(at, () => [readItem(item, at, index)], []);
    });
  }

  private recover<T>(where: string, read: () => T, fallback: T, outcome: string): T {
    try {
      return this.required(where, read);
    } catch (error) {
      if (!this.tolerant) throw error;
      this.problems.push(`${(error as ReadError).message}. ${outcome}`);
      return fallback;
    }
  }
}

function readObject(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) throw new Error("Expected an object");
  return value as Record<string, unknown>;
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

function readUnit(value: unknown): Unit {
  if (value !== "kg" && value !== "lbs") throw new Error("Unrecognized weight unit");
  return value;
}

/** A rule with `defaults` fills each missing or unreadable field from them. Without, every field is required. */
function readRule(r: Reader, value: unknown, at: string, defaults?: IncrementRule): IncrementRule {
  const rule = readObject(value);
  const field = <T>(key: keyof IncrementRule, read: (value: unknown) => T, fallback: T | undefined): T =>
    fallback === undefined
      ? r.required(`${at}.${key}`, () => read(rule[key]))
      : r.orDefault(`${at}.${key}`, () => read(rule[key] ?? fallback), fallback);
  return {
    enabled: field("enabled", readBoolean, defaults?.enabled),
    step: field("step", readNumber, defaults?.step),
    targetReps: field("targetReps", readNumber, defaults?.targetReps),
  };
}

function readSettings(r: Reader, value: unknown): Settings {
  const defaults = defaultSettings();
  const input = r.orDefault("settings", () => readObject(value ?? {}), {});
  const field = <T>(key: keyof Settings, read: (value: unknown) => T, fallback: T): T =>
    r.orDefault(`settings.${key}`, () => read(input[key] ?? fallback), fallback);
  return {
    unit: field("unit", readUnit, defaults.unit),
    defaultSets: field("defaultSets", readNumber, defaults.defaultSets),
    defaultReps: field("defaultReps", readNumber, defaults.defaultReps),
    defaultRestSec: field("defaultRestSec", readNumber, defaults.defaultRestSec),
    increment: field("increment", (rule) => readRule(r, rule, "settings.increment", defaults.increment), defaults.increment),
  };
}

function readSetSpec(r: Reader, value: unknown, at: string): SetSpec {
  const set = readObject(value);
  return {
    reps: r.required(`${at}.reps`, () => readNumber(set.reps)),
    weight: r.required(`${at}.weight`, () => readNumber(set.weight)),
    ...r.orDefault(`${at}.maxReps`, () => (set.maxReps === undefined ? {} : { maxReps: readNumber(set.maxReps) }), {}),
  };
}

function readSchemes(r: Reader, exercise: Record<string, unknown>, at: string): BackupExercise["schemes"] {
  const sets = (value: unknown, where: string): SetSpec[] => r.list(where, value, (set, setAt) => readSetSpec(r, set, setAt));
  if (r.version === 1) return bothModes(r.orDefault(`${at}.sets`, () => sets(exercise.sets ?? [], `${at}.sets`), []));
  const input = r.orDefault(`${at}.schemes`, () => readObject(exercise.schemes ?? {}), {});
  const style = (mode: PlanMode): SetSpec[] | undefined => {
    const where = `${at}.schemes.${mode}`;
    return r.orDefault(where, () => (input[mode] == null ? undefined : sets(input[mode], where)), undefined);
  };
  return { fixed: style("fixed"), perSet: style("perSet") };
}

function readExercise(r: Reader, value: unknown, at: string, settings: Settings): BackupExercise {
  const exercise = readObject(value);
  return {
    id: r.orDefault(`${at}.id`, () => (exercise.id == null ? newId() : readString(exercise.id)), newId()),
    name: r.orDefault(`${at}.name`, () => readString(exercise.name ?? EXERCISE_NAME), EXERCISE_NAME),
    bodyweight: r.orDefault(`${at}.bodyweight`, () => readBoolean(exercise.bodyweight ?? false), false),
    schemes: readSchemes(r, exercise, at),
    restSec: r.orDefault(`${at}.restSec`, () => readNumber(exercise.restSec ?? settings.defaultRestSec), settings.defaultRestSec),
    increment: r.orDefault(
      `${at}.increment`,
      () => (exercise.increment == null ? null : readRule(r, exercise.increment, `${at}.increment`)),
      null,
    ),
    incrementLastSetOnly: r.orDefault(
      `${at}.incrementLastSetOnly`,
      () => readBoolean(exercise.incrementLastSetOnly ?? false),
      false,
    ),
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

function readDay(r: Reader, value: unknown, at: string): PlanDay {
  const day = readObject(value);
  const exerciseId = (id: unknown, idAt: string): string => r.required(idAt, () => readString(id));
  const slots = r.version < 4
    ? r.list(`${at}.exerciseIds`, day.exerciseIds ?? [], (id, idAt) => [exerciseId(id, idAt)])
    : r.list(`${at}.slots`, day.slots, (slot, slotAt) => r.list(slotAt, slot, exerciseId));
  return {
    id: r.required(`${at}.id`, () => readString(day.id)),
    name: r.required(`${at}.name`, () => readString(day.name)),
    slots,
  };
}

function readPlan(r: Reader, value: unknown, at: string): Plan {
  const plan = readObject(value);
  return {
    id: r.orDefault(`${at}.id`, () => (plan.id == null ? newId() : readString(plan.id)), newId()),
    name: r.orDefault(`${at}.name`, () => readString(plan.name ?? PLAN_NAME), PLAN_NAME),
    mode: r.orDefault(`${at}.mode`, () => readMode(plan.mode ?? "fixed"), "fixed"),
    days: r.orDefault(`${at}.days`, () => r.list(`${at}.days`, plan.days ?? [], (day, dayAt) => readDay(r, day, dayAt)), []),
  };
}

function readPlanIndex(value: unknown): number | null {
  if (value === null) return null;
  const index = readNumber(value);
  if (!Number.isSafeInteger(index) || index < 0) throw new Error("Invalid planned set index");
  return index;
}

function readLoggedSet(r: Reader, value: unknown, at: string, index: number): LoggedSet {
  const set = readObject(value);
  const targetReps = r.required(`${at}.targetReps`, () => readNumber(set.targetReps));
  const weight = r.required(`${at}.weight`, () => readNumber(set.weight));
  if (r.version < 3) {
    const done = set.reps !== null;
    const reps = done ? r.required(`${at}.reps`, () => readNumber(set.reps)) : targetReps;
    return { targetReps, weight, reps, done, planIndex: index };
  }
  return {
    targetReps,
    weight,
    reps: r.required(`${at}.reps`, () => readNumber(set.reps)),
    done: r.required(`${at}.done`, () => readBoolean(set.done)),
    planIndex: r.required(`${at}.planIndex`, () => readPlanIndex(set.planIndex)),
    ...r.orDefault(`${at}.minReps`, () => (set.minReps === undefined ? {} : { minReps: readNumber(set.minReps) }), {}),
  };
}

function readLoggedExercise(r: Reader, value: unknown, at: string): LoggedExercise {
  const exercise = readObject(value);
  const group = (): { group?: string[] } =>
    exercise.group === undefined ? {} : { group: r.list(`${at}.group`, exercise.group, (id, idAt) => r.required(idAt, () => readString(id))) };
  return {
    exerciseId: r.required(`${at}.exerciseId`, () => readString(exercise.exerciseId)),
    name: r.required(`${at}.name`, () => readString(exercise.name)),
    bodyweight: r.required(`${at}.bodyweight`, () => readBoolean(exercise.bodyweight)),
    sets: r.list(`${at}.sets`, exercise.sets, (set, setAt, index) => readLoggedSet(r, set, setAt, index)),
    ...r.orDefault(`${at}.group`, group, {}),
  };
}

function readWorkout(r: Reader, value: unknown, at: string): WorkoutLog {
  const workout = readObject(value);
  const text = (key: string): string => r.required(`${at}.${key}`, () => readString(workout[key]));
  return {
    id: text("id"),
    planId: text("planId"),
    planName: text("planName"),
    mode: r.required(`${at}.mode`, () => readMode(workout.mode)),
    dayId: text("dayId"),
    dayName: text("dayName"),
    startedAt: r.required(`${at}.startedAt`, () => readNumber(workout.startedAt)),
    finishedAt: r.required(`${at}.finishedAt`, () => (workout.finishedAt === null ? null : readNumber(workout.finishedAt))),
    exercises: r.list(`${at}.exercises`, workout.exercises, (exercise, exerciseAt) => readLoggedExercise(r, exercise, exerciseAt)),
  };
}

/** Throws when the backup is not an object or has a missing, invalid, or unsupported version. */
function readData(value: unknown, tolerant: boolean): { data: AppData; problems: string[] } {
  const input = readObject(value);
  const version = readNumber(input.version);
  if (!Number.isInteger(version) || version < 1) throw new Error("Invalid backup version");
  if (version > DATA_VERSION) throw new Error(`Data version ${version} is newer than this app`);

  const r = new Reader(version, tolerant);
  const settings = readSettings(r, input.settings);
  const plans = r.orSkip("plans", () => r.list("plans", input.plans, (plan, at) => readPlan(r, plan, at)), []);
  const exercises = r.orSkip(
    "exercises",
    () => r.list("exercises", input.exercises, (exercise, at) => readExercise(r, exercise, at, settings)),
    [],
  );
  if (version < 5) migrateFullBodyRepRanges(exercises, plans);
  const firstPlanId = plans[0]?.id ?? null;
  const data: AppData = {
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
    defaultPlanId: r.orDefault(
      "defaultPlanId",
      () => (input.defaultPlanId === undefined ? firstPlanId : readNullableString(input.defaultPlanId)),
      firstPlanId,
    ),
    history: r.orSkip(
      "history",
      () => (input.history === undefined ? [] : r.list("history", input.history, (workout, at) => readWorkout(r, workout, at))),
      [],
    ),
    activeWorkout: r.orSkip(
      "activeWorkout",
      () => (input.activeWorkout == null ? null : readWorkout(r, input.activeWorkout, "activeWorkout")),
      null,
    ),
  };
  return { data, problems: r.problems };
}

/** Reads a backup file, upgrades older versions and fills in omitted fields. Throws on the first value it can't read. */
export function readBackup(json: string): AppData {
  return readBackupValue(JSON.parse(json));
}

/** Reads an already parsed backup, such as the backup inside a saved Google Drive sync record. */
export function readBackupValue(value: unknown): AppData {
  return readData(value, false).data;
}

/**
 * Reads the app's saved data like a backup, but keeps what it can.
 * An unreadable value gets its field's default, or the smallest piece holding it is skipped.
 * Throws only when nothing can be read. `problems` lists each value that couldn't be read.
 */
export function readSavedData(json: string): { data: AppData; problems: string[] } {
  return readData(JSON.parse(json), true);
}
