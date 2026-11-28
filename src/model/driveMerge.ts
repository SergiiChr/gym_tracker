import type { AppData, Exercise, Plan, Settings, WorkoutLog } from "./types";
import { convertData, convertWeight, formatWeight, STEP_OPTIONS } from "./units";

export type SyncSide = "Online" | "Local";

export interface SyncConflict {
  key: string;
  name: string;
  online: string;
  local: string;
}

export type DriveData = Omit<AppData, "activeWorkout"> & { activeWorkout: null };

export function driveData(data: AppData): DriveData {
  return { ...data, activeWorkout: null };
}

export function sameData(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length
      && a.every((value, i) => sameData(value, b[i]));
  }
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  return [...new Set([...Object.keys(left), ...Object.keys(right)])].every((key) => sameData(left[key], right[key]));
}

type Identify<T> = (value: T) => string;
type Describe<T> = (value: T, side: SyncSide) => string;
type Changes = { online: boolean; local: boolean };
type Library = Pick<DriveData, "settings" | "plans" | "exercises" | "defaultPlanId">;

export function mergeDriveData(
  base: DriveData | undefined,
  online: DriveData,
  local: DriveData,
  hasLocalData: boolean,
  choices: ReadonlyMap<string, SyncSide>,
  unresolved?: ReadonlySet<string>,
): { data: DriveData; conflicts: SyncConflict[] } {
  if (!hasLocalData) return { data: online, conflicts: [] };

  const conflicts: SyncConflict[] = [];
  function choose<T>(
    key: string, name: string, base: T, online: T, local: T, describe: Describe<T>, changes?: Changes,
  ): T {
    if (sameData(online, local)) return local;
    if (!unresolved?.has(key)) {
      const changedOnline = changes?.online ?? !sameData(base, online);
      const changedLocal = changes?.local ?? !sameData(base, local);
      if (!changedOnline && !changedLocal) return base;
      if (!changedLocal) return online;
      if (!changedOnline) return local;
    }
    const side = choices.get(key);
    if (!side) conflicts.push({ key, name, online: describe(online, "Online"), local: describe(local, "Local") });
    return side === "Online" ? online : local;
  }

  function mergeItems<T extends { id: string }>(
    name: string,
    base: T[],
    online: T[],
    local: T[],
    label: Identify<T>,
    describe: Describe<T>,
    options?: { ignoreOrder?: boolean; changes?: (id: string) => Changes },
  ): T[] {
    const baseById = new Map(base.map((item) => [item.id, item]));
    const onlineById = new Map(online.map((item) => [item.id, item]));
    const localById = new Map(local.map((item) => [item.id, item]));
    const common = (items: T[]): string[] => items
      .filter(({ id }) => baseById.has(id) && onlineById.has(id) && localById.has(id))
      .map(({ id }) => id);
    const order = options?.ignoreOrder ? common(local) : choose(
      name + "-order", `${name} order`, common(base), common(online), common(local),
      (ids) => ids.map((id) => label(localById.get(id)!)).join(", "),
    );
    const first = sameData(order, common(local)) ? local : online;
    return [...new Set([...first, ...online, ...local].map((item) => item.id))].flatMap((id) => {
      const baseItem = baseById.get(id);
      const onlineItem = onlineById.get(id);
      const localItem = localById.get(id);
      const title = label((baseItem ?? localItem ?? onlineItem)!);
      const result = choose(`${name}-${id}`, `${name} · ${title}`, baseItem, onlineItem, localItem,
        (item, side) => item ? describe(item, side) : "Deleted", options?.changes?.(id));
      return result ? [result] : [];
    });
  }

  const library = ({ settings, plans, exercises, defaultPlanId }: DriveData): Library => ({
    settings, plans, exercises, defaultPlanId,
  });
  const onlineLibrary = library(online);
  const localLibrary = library(local);
  const firstLibrary = base ? undefined : choose(
    "library", "Plan library and settings", undefined, onlineLibrary, localLibrary,
    (version) => version ? describeLibrary(version, version === onlineLibrary ? localLibrary : onlineLibrary) : "",
  );
  const settings = base
    ? choose("settings", "Settings", base.settings, online.settings, local.settings, describeSettings)
    : firstLibrary!.settings;
  const onlineBase = base && convertUnits(base, online.settings.unit);
  const localBase = base && convertUnits(base, local.settings.unit);
  // Converted to the unit of the kept settings, so weights compare.
  const convertedOnline = convertUnits(online, settings.unit, onlineBase);
  const convertedLocal = convertUnits(local, settings.unit, localBase);
  const convertedBase = base && convertUnits(base, settings.unit);
  const exercises = convertedBase ? mergeItems(
    "Exercise", convertedBase.exercises, convertedOnline.exercises, convertedLocal.exercises,
    (exercise) => exercise.name, (exercise) => describeExercise(exercise, settings.unit), {
      changes: itemChanges(onlineBase!.exercises, online.exercises, localBase!.exercises, local.exercises),
    },
  ) : firstLibrary!.exercises;
  const plans = convertedBase ? mergeItems(
    "Plan", convertedBase.plans, convertedOnline.plans, convertedLocal.plans, (plan) => plan.name,
    (plan, side) => describePlan(plan, side === "Online" ? convertedOnline : convertedLocal,
      [...convertedOnline.exercises, ...convertedLocal.exercises]),
  ) : firstLibrary!.plans;
  const defaultPlanId = convertedBase ? choose(
    "default-plan", "Default plan",
    convertedBase.defaultPlanId, convertedOnline.defaultPlanId, convertedLocal.defaultPlanId,
    (id) => [...convertedLocal.plans, ...convertedOnline.plans].find((plan) => plan.id === id)?.name ?? "None",
  ) : firstLibrary!.defaultPlanId;
  const history = mergeItems("Workout", convertedBase?.history ?? [], convertedOnline.history, convertedLocal.history,
    (workout) => workout.dayName, describeWorkout, {
      ignoreOrder: true,
      changes: onlineBase && localBase
        ? itemChanges(onlineBase.history, online.history, localBase.history, local.history)
        : undefined,
    })
    .sort((a, b) => (b.finishedAt ?? b.startedAt) - (a.finishedAt ?? a.startedAt) || a.id.localeCompare(b.id));
  const exerciseIds = new Set(exercises.map((exercise) => exercise.id));
  const validPlans = plans.map((plan) => ({
    ...plan,
    days: plan.days.map((day) => ({
      ...day,
      slots: day.slots.map((slot) => slot.filter((id) => exerciseIds.has(id))).filter((slot) => slot.length),
    })),
  }));
  return {
    data: {
      version: local.version,
      settings,
      plans: validPlans,
      exercises,
      defaultPlanId: defaultPlanId === null || validPlans.some((plan) => plan.id === defaultPlanId)
        ? defaultPlanId : validPlans[0]?.id ?? null,
      history,
      activeWorkout: null,
    },
    conflicts,
  };
}

function convertUnits(data: DriveData, unit: Settings["unit"], base?: DriveData): DriveData {
  if (data.settings.unit === unit) return data;
  const converted = structuredClone(data);
  convertData(converted, unit);
  if (!base) return converted;
  const previous = new Map(base.exercises.map((exercise) => [exercise.id, exercise.increment?.step]));
  for (const [i, exercise] of data.exercises.entries()) {
    const step = exercise.increment?.step;
    const rule = converted.exercises[i]?.increment;
    if (step === undefined || !rule || step === previous.get(exercise.id)) continue;
    const weight = convertWeight(step, data.settings.unit, unit);
    rule.step = STEP_OPTIONS[unit].reduce((best, option) =>
      Math.abs(option - weight) < Math.abs(best - weight) ? option : best);
  }
  return converted;
}

function itemChanges<T extends { id: string }>(onlineBase: T[], online: T[], localBase: T[], local: T[]) {
  const index = (items: T[]) => new Map(items.map((item) => [item.id, item]));
  const onlineBaseById = index(onlineBase);
  const localBaseById = index(localBase);
  const onlineById = index(online);
  const localById = index(local);
  return (id: string): Changes => ({
    online: !sameData(onlineBaseById.get(id), onlineById.get(id)),
    local: !sameData(localBaseById.get(id), localById.get(id)),
  });
}

function describeLibrary(library: Library, other: Library): string {
  const planNames = library.plans.map((plan) => plan.name).join(", ") || "No plans";
  const defaultPlan = library.plans.find(({ id }) => id === library.defaultPlanId)?.name ?? "None";
  const otherPlans = new Map(other.plans.map((plan) => [plan.name, describePlan(plan, other)]));
  const otherExercises = new Map(other.exercises.map((exercise) =>
    [exercise.name, describeExercise(exercise, other.settings.unit)]));
  const plans = library.plans.map((plan) => describePlan(plan, library))
    .filter((description, i) => description !== otherPlans.get(library.plans[i]!.name));
  const exercises = library.exercises.map((exercise) => describeExercise(exercise, library.settings.unit))
    .filter((description, i) => description !== otherExercises.get(library.exercises[i]!.name));
  return [planNames, `Default plan (${defaultPlan})`, `${library.exercises.length} exercises`,
    describeSettings(library.settings), ...plans, ...exercises].join(" · ");
}

function describeWorkout(workout: WorkoutLog): string {
  const date = new Date(workout.startedAt).toLocaleDateString();
  return `${workout.planName} · ${date} · ${workout.exercises.length} exercises`;
}

function describePlan(
  plan: Plan, library: Pick<Library, "exercises" | "settings">, compared = library.exercises,
): string {
  const exercises = new Map(library.exercises.map((exercise) => [exercise.id, exercise]));
  const idsByName = new Map<string, Set<string>>();
  for (const { id, name } of compared) {
    const ids = idsByName.get(name) ?? new Set<string>();
    ids.add(id);
    idsByName.set(name, ids);
  }
  const exerciseLabel = (id: string): string => {
    const exercise = exercises.get(id);
    if (!exercise) return "";
    return (idsByName.get(exercise.name)?.size ?? 0) > 1
      ? `${exercise.name} (${describeSets(exercise, plan.mode, library.settings.unit)})`
      : exercise.name;
  };
  const days = plan.days.map(({ name, slots }) => {
    const list = slots.map((slot) => slot.map(exerciseLabel).join(" / ")).join(", ");
    return list ? `${name} (${list})` : name;
  });
  return [plan.name, plan.mode === "fixed" ? "Same weight" : "Weight per set", ...days].join(" · ");
}

function describeExercise(exercise: Exercise, unit: Settings["unit"]): string {
  return [
    exercise.name, exercise.bodyweight ? "Bodyweight" : "Weighted", `${exercise.restSec} sec rest`,
    `Same weight (${describeSets(exercise, "fixed", unit)})`,
    `Weight per set (${describeSets(exercise, "perSet", unit)})`,
    describeIncrement(exercise.increment, unit), exercise.incrementLastSetOnly ? "Last set only" : "All sets",
  ].join(" · ");
}

function describeSets(exercise: Exercise, mode: Plan["mode"], unit: Settings["unit"]): string {
  return exercise.schemes[mode].map(({ reps, maxReps, weight }) => {
    const range = maxReps === undefined ? reps : `${reps}–${maxReps}`;
    return `${range} reps at ${formatWeight(weight)} ${unit}`;
  }).join(", ") || "No sets";
}

function describeSettings(settings: Settings): string {
  return [settings.unit, `${settings.defaultSets} sets`, `${settings.defaultReps} reps`,
    `${settings.defaultRestSec} sec rest`, describeIncrement(settings.increment, settings.unit)].join(" · ");
}

function describeIncrement(rule: Exercise["increment"], unit: Settings["unit"]): string {
  if (!rule) return "Use default auto-increment";
  const ruleText = `${formatWeight(rule.step)} ${unit} step at ${rule.targetReps} reps`;
  return rule.enabled ? ruleText : `${ruleText} · Auto-increment off`;
}
