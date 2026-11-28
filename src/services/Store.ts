import { readBackup } from "../model/backup";
import { presetData } from "../model/presets";
import type { AppData, Exercise, Plan } from "../model/types";
import { log } from "./log";

const STORAGE_KEY = "gym-tracker";

export type KeyValueStorage = Pick<Storage, "getItem" | "setItem">;

/** Keeps data for the current page load only. */
export class MemoryStorage implements KeyValueStorage {
  private readonly items = new Map<string, string>();

  getItem(key: string): string | null {
    return this.items.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.items.set(key, value);
  }
}

/** localStorage, or an in-memory stand-in when the browser blocks it (private mode, sandboxed previews). */
export function browserStorage(): KeyValueStorage {
  try {
    localStorage.setItem(`${STORAGE_KEY}-probe`, "1");
    localStorage.removeItem(`${STORAGE_KEY}-probe`);
    return localStorage;
  } catch (error) {
    log.warn("localStorage is unavailable, data will not persist", error);
    return new MemoryStorage();
  }
}

/** Owns the app data and persists it as a single JSON blob. Callers mutate `data` and then call `save()`. */
export class Store {
  data: AppData;

  constructor(private readonly storage: KeyValueStorage) {
    this.data = this.load();
  }

  /** A failed write (storage full or blocked) is logged and the data stays in memory; the next save tries again. */
  save(): void {
    try {
      this.storage.setItem(STORAGE_KEY, JSON.stringify(this.data));
    } catch (error) {
      log.error("Couldn't save data", error);
    }
  }

  exercise(id: string): Exercise | undefined {
    return this.data.exercises.find((e) => e.id === id);
  }

  plan(id: string | null): Plan | undefined {
    return this.data.plans.find((p) => p.id === id);
  }

  defaultPlan(): Plan | undefined {
    return this.plan(this.data.defaultPlanId) ?? this.data.plans[0];
  }

  /** Removes the exercise and its references from every plan day. History keeps its own copy. */
  deleteExercise(id: string): void {
    this.data.exercises = this.data.exercises.filter((e) => e.id !== id);
    for (const plan of this.data.plans) {
      for (const day of plan.days) day.slots = day.slots.map((slot) => slot.filter((e) => e !== id)).filter((slot) => slot.length > 0);
    }
    this.save();
  }

  deletePlan(id: string): void {
    this.data.plans = this.data.plans.filter((p) => p.id !== id);
    if (this.data.defaultPlanId === id) this.data.defaultPlanId = this.data.plans[0]?.id ?? null;
    this.save();
  }

  exportJson(): string {
    return JSON.stringify(this.data, null, 2);
  }

  /** Throws on invalid input so the caller can report it; current data stays untouched. */
  importJson(json: string): void {
    this.data = readBackup(json);
    this.save();
  }

  private load(): AppData {
    try {
      const raw = this.storage.getItem(STORAGE_KEY);
      if (raw !== null) return readBackup(raw);
    } catch (error) {
      // Leaves the original data in storage until the next change.
      log.error("Couldn't load saved data, starting from presets", error);
    }
    return presetData();
  }
}
