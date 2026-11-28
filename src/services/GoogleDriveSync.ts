import {
  driveData, mergeDriveData, sameData, type DriveData, type SyncConflict, type SyncSide,
} from "../model/driveMerge";
import { migrate, withDefaults } from "../model/migrate";
import type { AppData } from "../model/types";
import { convertData } from "../model/units";
import { DriveRequestError, GoogleDrive, type DriveBackup } from "./GoogleDrive";
import { log } from "./log";
import type { KeyValueStorage, Store } from "./Store";

const CHECKPOINT_KEY = "gym-tracker-drive-sync";
const SYNC_DELAY_MS = 1500;
export const DRIVE_POLL_MS = 30_000;

export type DriveStatus =
  | { kind: "disconnected" | "expired" | "syncing" | "waiting" }
  | { kind: "error"; message: string }
  | { kind: "conflict"; reviewId: number; conflicts: SyncConflict[] }
  | { kind: "synced"; at: number };

interface Session {
  drive: GoogleDrive;
  expiresAt: number;
  cancel: AbortController;
}

interface Checkpoint {
  id: string;
  revision: string;
  data: DriveData;
}

interface ConflictReview {
  id: number;
  file: DriveBackup;
  local: DriveData;
  choices: Map<string, SyncSide>;
}

/** Pulls the latest Drive backup before reconciling or uploading local changes. */
export class GoogleDriveSync {
  private session: Session | undefined;
  private working: Session | undefined;
  private checkpoint: Checkpoint | undefined;
  private review: ConflictReview | undefined;
  private nextReviewId = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private applying = false;
  private queued = false;
  private readonly listeners = new Set<() => void>();
  private current: DriveStatus = { kind: "disconnected" };

  constructor(
    readonly clientId: string,
    private readonly store: Store,
    private readonly storage: KeyValueStorage,
    private readonly canApply: () => boolean,
    private readonly onApply: () => void,
  ) {
    this.checkpoint = this.loadCheckpoint();
    store.onSave(() => {
      if (!this.applying) this.schedule();
    });
  }

  get status(): DriveStatus {
    return this.current;
  }

  onStatus(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async connect(token: string, expiresAt: number): Promise<void> {
    this.disconnect();
    const cancel = new AbortController();
    this.session = { drive: new GoogleDrive(token, cancel.signal), expiresAt, cancel };
    await this.sync();
  }

  disconnect(): void {
    this.endSession("disconnected");
  }

  resolve(reviewId: number, key: string, side: SyncSide): void {
    if (this.review?.id !== reviewId || this.current.kind !== "conflict"
      || !this.current.conflicts.some((conflict) => conflict.key === key)) return;
    this.review.choices.set(key, side);
    void this.sync();
  }

  async sync(): Promise<void> {
    clearTimeout(this.timer);
    const session = this.session;
    if (!session) return;
    if (Date.now() >= session.expiresAt) {
      this.endSession("expired");
      return;
    }
    if (this.working === session) {
      this.queued = true;
      return;
    }
    this.working = session;
    if (this.current.kind !== "conflict") this.setStatus({ kind: "syncing" });
    try {
      await this.reconcile(session);
    } catch (error) {
      if (this.session !== session) return;
      if (error instanceof DriveRequestError && error.status === 401) {
        this.endSession("expired");
      } else {
        log.warn("Google Drive sync failed", error);
        this.setStatus({ kind: "error", message: "Couldn't sync with Google Drive. Your data is still on this device." });
      }
    } finally {
      if (this.working === session) {
        this.working = undefined;
        if (this.queued) {
          this.queued = false;
          this.schedule();
        }
      }
    }
  }

  private async reconcile(session: Session): Promise<void> {
    const file = await session.drive.findBackup();
    const checkpoint = file && this.checkpoint?.id === file.id ? this.checkpoint : undefined;
    let online: DriveData | undefined;
    if (file) {
      online = checkpoint?.revision === file.headRevisionId
        ? checkpoint.data
        : readDriveData(await session.drive.downloadBackup(file));
    }
    if (this.session !== session) return;

    const local = structuredClone(driveData(this.store.data));
    if (!sameBackup(this.review?.file ?? null, file) || !sameData(this.review?.local, local)) this.review = undefined;
    const choices = this.review?.choices ?? new Map<string, SyncSide>();
    const merged = online
      ? mergeDriveData(checkpoint?.data, online, local, this.store.hasLocalData, choices)
      : { data: local, conflicts: [] };
    if (file && merged.conflicts.length) {
      this.review ??= { id: this.nextReviewId++, file, local, choices };
      this.setStatus({ kind: "conflict", reviewId: this.review.id, conflicts: merged.conflicts });
      return;
    }
    const needsApply = !sameData(local, merged.data);
    const needsUpload = !online || !sameData(online, merged.data);
    if (needsApply && !this.canApply()) {
      this.setStatus({ kind: "waiting" });
      return;
    }
    if (needsApply || needsUpload) {
      // If a different device uploaded during the pull, reconcile its changes before publishing ours.
      const latest = await session.drive.findBackup();
      if (this.session !== session) return;
      if (!sameBackup(file, latest) || !sameData(local, driveData(this.store.data))) {
        this.queued = true;
        return;
      }
      if (needsApply && !this.canApply()) {
        this.setStatus({ kind: "waiting" });
        return;
      }
    }
    if (needsApply) this.apply(merged.data);
    let saved = file;
    if (needsUpload) {
      const json = JSON.stringify(merged.data);
      saved = file ? await session.drive.updateBackup(file, json) : await session.drive.createBackup(json);
    }
    if (this.session !== session || !saved) return;
    this.review = undefined;
    this.saveCheckpoint(saved, merged.data);
    this.setStatus({ kind: "synced", at: Date.now() });
  }

  private apply(data: DriveData): void {
    const local = this.store.data;
    const next: AppData = { ...structuredClone(data), activeWorkout: local.activeWorkout };
    if (local.activeWorkout && local.settings.unit !== next.settings.unit) {
      const workoutOnly = {
        ...local,
        settings: structuredClone(local.settings),
        exercises: [],
        history: [],
        activeWorkout: structuredClone(local.activeWorkout),
      };
      convertData(workoutOnly, next.settings.unit);
      next.activeWorkout = workoutOnly.activeWorkout;
    }
    this.applying = true;
    try {
      this.store.data = next;
      this.store.save();
      this.onApply();
    } finally {
      this.applying = false;
    }
  }

  private endSession(kind: "disconnected" | "expired"): void {
    clearTimeout(this.timer);
    this.session?.cancel.abort();
    this.session = undefined;
    this.review = undefined;
    this.queued = false;
    this.setStatus({ kind });
  }

  private schedule(): void {
    if (!this.session) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.sync(), SYNC_DELAY_MS);
  }

  private setStatus(status: DriveStatus): void {
    this.current = status;
    for (const listener of this.listeners) listener();
  }

  private loadCheckpoint(): Checkpoint | undefined {
    try {
      const raw = this.storage.getItem(CHECKPOINT_KEY);
      if (!raw) return undefined;
      const value = JSON.parse(raw) as Checkpoint;
      if (typeof value.id !== "string" || typeof value.revision !== "string") return undefined;
      return { ...value, data: validateDriveData(value.data) };
    } catch (error) {
      log.warn("Couldn't read the last Google Drive sync", error);
      return undefined;
    }
  }

  private saveCheckpoint(file: DriveBackup, data: DriveData): void {
    if (this.checkpoint?.id === file.id && this.checkpoint.revision === file.headRevisionId) return;
    this.checkpoint = { id: file.id, revision: file.headRevisionId, data };
    if (!this.store.lastSaveSucceeded) return;
    try {
      this.storage.setItem(CHECKPOINT_KEY, JSON.stringify(this.checkpoint));
    } catch (error) {
      log.warn("Couldn't save the last Google Drive sync", error);
    }
  }
}

function sameBackup(left: DriveBackup | null, right: DriveBackup | null): boolean {
  return left?.id === right?.id && left?.headRevisionId === right?.headRevisionId;
}

function readDriveData(json: string): DriveData {
  return validateDriveData(JSON.parse(json) as AppData);
}

function validateDriveData(raw: AppData): DriveData {
  if (!raw || !Number.isInteger(raw.version) || raw.version < 1 || !Array.isArray(raw.plans)
    || !Array.isArray(raw.exercises) || !Array.isArray(raw.history)
    || (raw.settings?.unit !== "kg" && raw.settings?.unit !== "lbs")) {
    throw new Error("Invalid Google Drive backup.");
  }
  const data = withDefaults(migrate({ ...raw, activeWorkout: null }));
  if (!validEntries(data.plans, (plan) => typeof plan.name === "string" && Array.isArray(plan.days)
    && validEntries(plan.days, (day) => typeof day.name === "string" && Array.isArray(day.slots)
      && day.slots.every((slot) => Array.isArray(slot) && slot.every((id) => typeof id === "string"))))
    || !validEntries(data.exercises, (exercise) => typeof exercise.name === "string"
      && Object.values(exercise.schemes).every((sets) => Array.isArray(sets)
        && sets.every((set) => set && Number.isFinite(set.reps) && Number.isFinite(set.weight))))
    || !validEntries(data.history, (workout) => Number.isFinite(workout.startedAt)
      && Array.isArray(workout.exercises) && workout.exercises.every((exercise) => exercise
        && Array.isArray(exercise.sets) && exercise.sets.every((set) => set && Number.isFinite(set.weight))))) {
    throw new Error("Invalid Google Drive backup.");
  }
  if (raw.defaultPlanId === null) data.defaultPlanId = null;
  return driveData(data);
}

function validEntries<T extends { id: string }>(entries: T[], valid: (entry: T) => boolean): boolean {
  const ids = new Set<string>();
  return entries.every((entry) => {
    if (!entry || typeof entry.id !== "string" || !entry.id || ids.has(entry.id) || !valid(entry)) return false;
    ids.add(entry.id);
    return true;
  });
}
