import { readBackup, readSavedData } from "../model/backup";
import { presetData } from "../model/presets";
import type { AppData, Exercise, Plan } from "../model/types";
import { log } from "./log";

const STORAGE_KEY = "gym-tracker";
/** The latest saved data that couldn't be read in full, kept so it can be recovered from the error log export. */
const UNREAD_KEY = "gym-tracker-unread";

export type KeyValueStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** How much of the saved data couldn't be read when the app opened: some of it, or all of it. */
export type UnreadData = "part" | "all";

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
  /** Null when the saved data was read in full or there was none. */
  unread: UnreadData | null = null;

  #hasLocalData = false;
  #lastSaveSucceeded = true;
  private readonly saveListeners = new Set<() => void>();

  constructor(private readonly storage: KeyValueStorage) {
    this.data = this.load();
  }

  /** True once data was loaded from or saved to this device, rather than only generated from presets. */
  get hasLocalData(): boolean {
    return this.#hasLocalData;
  }

  get lastSaveSucceeded(): boolean {
    return this.#lastSaveSucceeded;
  }

  onSave(listener: () => void): () => void {
    this.saveListeners.add(listener);
    return () => this.saveListeners.delete(listener);
  }

  /** A failed write (storage full or blocked) is logged and the data stays in memory; the next save tries again. */
  save(): void {
    this.#hasLocalData = true;
    try {
      this.storage.setItem(STORAGE_KEY, JSON.stringify(this.data));
      this.#lastSaveSucceeded = true;
    } catch (error) {
      this.#lastSaveSucceeded = false;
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

  /** The latest saved data that couldn't be read in full, as it was stored. */
  unreadCopy(): string | null {
    return this.storage.getItem(UNREAD_KEY);
  }

  clearUnreadCopy(): void {
    this.storage.removeItem(UNREAD_KEY);
  }

  exportJson(): string {
    return JSON.stringify(this.data, null, 2);
  }

  /** Throws on invalid input so the caller can report it; current data stays untouched. */
  importJson(json: string): void {
    this.data = readBackup(json);
    this.save();
  }

  /** Keeps what it can read, and a copy of the stored text when some of it couldn't be read. */
  private load(): AppData {
    const raw = this.storage.getItem(STORAGE_KEY);
    if (raw === null) return presetData();
    try {
      const { data, problems } = readSavedData(raw);
      if (problems.length > 0) {
        log.error("Some saved data couldn't be read and was left out", problems.join("\n"));
        this.keepUnreadCopy(raw, "part");
      }
      this.#hasLocalData = true;
      return data;
    } catch (error) {
      log.error("Couldn't read saved data, starting from presets", error);
      this.keepUnreadCopy(raw, "all");
      return presetData();
    }
  }

  private keepUnreadCopy(raw: string, unread: UnreadData): void {
    this.unread = unread;
    try {
      this.storage.setItem(UNREAD_KEY, raw);
    } catch (error) {
      log.error("Couldn't keep a copy of the saved data that couldn't be read", error);
    }
  }
}
