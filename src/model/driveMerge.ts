import type { AppData, Exercise, Plan, Settings, WorkoutLog } from "./types";
import { convertData, formatWeight } from "./units";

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

export function mergeDriveData(
  base: DriveData | undefined,
  online: DriveData,
  local: DriveData,
  localWasUsed: boolean,
  choices: ReadonlyMap<string, SyncSide>,
): { data: DriveData; conflicts: SyncConflict[] } {
  if (!localWasUsed) return { data: online, conflicts: [] };

  const conflicts: SyncConflict[] = [];
  function choose<T>(key: string, name: string, before: T, remote: T, here: T, describe: Identify<T>): T {
    if (sameData(remote, here)) return here;
    if (sameData(before, here)) return remote;
    if (sameData(before, remote)) return here;
    const side = choices.get(key);
    if (!side) conflicts.push({ key, name, online: describe(remote), local: describe(here) });
    return side === "Online" ? remote : here;
  }

  function mergeItems<T extends { id: string }>(
    name: string,
    before: T[],
    remote: T[],
    here: T[],
    label: Identify<T>,
    describe: Identify<T>,
    sortNewestFirst = false,
  ): T[] {
    const prior = new Map(before.map((item) => [item.id, item]));
    const onlineById = new Map(remote.map((item) => [item.id, item]));
    const localById = new Map(here.map((item) => [item.id, item]));
    const common = (items: T[]): string[] => items
      .filter(({ id }) => prior.has(id) && onlineById.has(id) && localById.has(id))
      .map(({ id }) => id);
    const order = sortNewestFirst ? common(here) : choose(
      name + "-order", `${name} order`, common(before), common(remote), common(here),
      (ids) => ids.map((id) => label(localById.get(id)!)).join(", "),
    );
    const first = sameData(order, common(here)) ? here : remote;
    return [...new Set([...first, ...remote, ...here].map((item) => item.id))].flatMap((id) => {
      const original = prior.get(id);
      const onDrive = onlineById.get(id);
      const onDevice = localById.get(id);
      const title = label((original ?? onDevice ?? onDrive)!);
      const result = choose(`${name}-${id}`, `${name} · ${title}`, original, onDrive, onDevice,
        (item) => item ? describe(item) : "Deleted");
      return result ? [result] : [];
    });
  }

  const library = ({ settings, plans, exercises, defaultPlanId }: DriveData) => ({
    settings, plans, exercises, defaultPlanId,
  });
  const firstLibrary = base ? undefined : choose(
    "library", "Plan library and settings", undefined, library(online), library(local),
    (version) => version ? [version.plans.map((plan) => plan.name).join(", ") || "No plans",
      `${version.exercises.length} exercises`, describeSettings(version.settings)].join(" · ") : "",
  );
  const settings = base
    ? choose("settings", "Settings", base.settings, online.settings, local.settings, describeSettings)
    : firstLibrary!.settings;
  const normalize = (data: DriveData): DriveData => {
    if (data.settings.unit === settings.unit) return data;
    const converted = structuredClone(data);
    convertData(converted, settings.unit);
    return converted;
  };
  const remote = normalize(online);
  const here = normalize(local);
  const before = base && normalize(base);
  const exercises = before ? mergeItems(
    "Exercise", before.exercises, remote.exercises, here.exercises, (exercise) => exercise.name,
    (exercise) => describeExercise(exercise, settings.unit),
  ) : firstLibrary!.exercises;
  const plans = before ? mergeItems(
    "Plan", before.plans, remote.plans, here.plans, (plan) => plan.name,
    (plan) => describePlan(plan, [...here.exercises, ...remote.exercises]),
  ) : firstLibrary!.plans;
  const defaultPlanId = before ? choose(
    "default-plan", "Default plan", before.defaultPlanId, remote.defaultPlanId, here.defaultPlanId,
    (id) => [...here.plans, ...remote.plans].find((plan) => plan.id === id)?.name ?? "None",
  ) : firstLibrary!.defaultPlanId;
  const history = mergeItems("Workout", before?.history ?? [], remote.history, here.history,
    (workout) => workout.dayName, describeWorkout, true)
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

function describeWorkout(workout: WorkoutLog): string {
  return `${workout.planName} · ${new Date(workout.startedAt).toLocaleDateString()} · ${workout.exercises.length} exercises`;
}

function describePlan(plan: Plan, exercises: Exercise[]): string {
  const names = new Map(exercises.map((exercise) => [exercise.id, exercise.name]));
  const days = plan.days.map(({ name, slots }) => {
    const list = slots.map((slot) => slot.map((id) => names.get(id)).join(" / ")).join(", ");
    return list ? `${name} (${list})` : name;
  });
  return [plan.name, plan.mode === "fixed" ? "Same weight" : "Weight per set", ...days].join(" · ");
}

function describeExercise(exercise: Exercise, unit: Settings["unit"]): string {
  const sets = (mode: Plan["mode"]): string => exercise.schemes[mode].map(({ reps, maxReps, weight }) => {
    const range = maxReps === undefined ? reps : `${reps}–${maxReps}`;
    return `${range} reps at ${formatWeight(weight)} ${unit}`;
  }).join(", ") || "No sets";
  return [
    exercise.name, exercise.bodyweight ? "Bodyweight" : "Weighted", `${exercise.restSec} sec rest`,
    `Same weight (${sets("fixed")})`, `Weight per set (${sets("perSet")})`,
    describeIncrement(exercise.increment, unit), exercise.incrementLastSetOnly ? "Last set only" : "All sets",
  ].join(" · ");
}

function describeSettings(settings: Settings): string {
  return [settings.unit, `${settings.defaultSets} sets`, `${settings.defaultReps} reps`,
    `${settings.defaultRestSec} sec rest`, describeIncrement(settings.increment, settings.unit)].join(" · ");
}

function describeIncrement(rule: Exercise["increment"], unit: Settings["unit"]): string {
  if (!rule) return "Use default auto-increment";
  const step = `${formatWeight(rule.step)} ${unit} step`;
  return rule.enabled ? `${step} at ${rule.targetReps} reps` : `${step} · Auto-increment off`;
}
