import { migrate, withDefaults } from "../model/migrate";
import { presetData } from "../model/presets";
import type { AppData, Exercise, Plan } from "../model/types";
import { log } from "./log";

const STORAGE_KEY = "gym-tracker";

export type KeyValueStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** Keeps data for the current page load only. */
export class MemoryStorage implements KeyValueStorage {
  private readonly items = new Map<string, string>();

  getItem(key: string): string | null {
    return this.items.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.items.set(key, value);
  }

  removeItem(key: string): void {
    this.items.delete(key);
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
  private saved = false;
  private saveSucceeded = true;
  private readonly saveListeners = new Set<() => void>();

  constructor(private readonly storage: KeyValueStorage) {
    this.data = this.load();
  }

  get hasLocalData(): boolean {
    return this.saved;
  }

  get lastSaveSucceeded(): boolean {
    return this.saveSucceeded;
  }

  onSave(listener: () => void): () => void {
    this.saveListeners.add(listener);
    return () => this.saveListeners.delete(listener);
  }

  /** A failed write (storage full or blocked) is logged and the data stays in memory; the next save tries again. */
  save(): void {
    this.saved = true;
    try {
      this.storage.setItem(STORAGE_KEY, JSON.stringify(this.data));
      this.saveSucceeded = true;
    } catch (error) {
      this.saveSucceeded = false;
      log.error("Couldn't save data", error);
    }
    for (const listener of this.saveListeners) listener();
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
    const parsed = JSON.parse(json) as AppData;
    if (typeof parsed.version !== "number" || !Array.isArray(parsed.exercises) || !Array.isArray(parsed.plans)) {
      throw new Error("Not a gym tracker backup");
    }
    this.data = withDefaults(migrate(parsed));
    this.save();
  }

  reset(): void {
    this.data = presetData();
    this.save();
  }

  private load(): AppData {
    const raw = this.storage.getItem(STORAGE_KEY);
    if (!raw) return presetData();
    try {
      const data = withDefaults(migrate(JSON.parse(raw) as AppData));
      this.saved = true;
      return data;
    } catch (error) {
      // Not saved back right away, so the broken blob can still be recovered until the next change.
      log.error("Stored data is corrupted, starting from presets", error);
      return presetData();
    }
  }
}
