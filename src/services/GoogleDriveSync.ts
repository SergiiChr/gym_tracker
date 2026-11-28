import {
  driveData, mergeDriveData, sameData, type DriveData, type SyncConflict, type SyncSide,
} from "../model/driveMerge";
import { migrate, withDefaults } from "../model/migrate";
import type { AppData } from "../model/types";
import { convertData } from "../model/units";
import { DRIVE_REQUEST_TIMEOUT_MS, DriveRequestError, GoogleDrive, stringIds, type DriveBackup } from "./GoogleDrive";
import { log } from "./log";
import type { KeyValueStorage, Store } from "./Store";

const CHECKPOINT_KEY = "gym-tracker-drive-sync";
const SYNC_DELAY_MS = 1500;
const SUPERSEDED_BACKUP_GRACE_MS = 5 * 60_000;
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
  roots: string[];
  data: DriveData;
}

interface ConflictReview {
  id: number;
  heads: string[];
  local: DriveData;
  choices: Map<string, SyncSide>;
}

interface MergedBase {
  data: DriveData;
  unresolved?: ReadonlySet<string>;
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
      } else if (error instanceof DriveRequestError && error.status === 404) {
        this.queued = true;
      } else {
        log.warn("Google Drive sync failed", error);
        this.setStatus({
          kind: "error",
          message: "Couldn't sync with Google Drive. Your data is still on this device.",
        });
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
    const backups = await session.drive.listBackups();
    if (this.session !== session) return;
    const local = structuredClone(driveData(this.store.data));
    const heads = backupHeads(backups);
    const headIds = heads.map(({ id }) => id);
    if (!sameData(this.review?.heads, headIds) || !sameData(this.review?.local, local)) this.review = undefined;
    const choices = this.review?.choices ?? new Map<string, SyncSide>();
    const merged = await this.mergeBackups(session.drive, backups, heads, local, choices);
    if (this.session !== session) return;
    if (!sameData(local, driveData(this.store.data))) {
      this.queued = true;
      return;
    }
    if (merged.conflicts.length) {
      this.review ??= { id: this.nextReviewId++, heads: headIds, local, choices };
      this.setStatus({ kind: "conflict", reviewId: this.review.id, conflicts: merged.conflicts });
      return;
    }
    const needsApply = !sameData(local, merged.data);
    const needsUpload = heads.length !== 1 || !sameData(merged.online, merged.data);
    if (needsApply && !this.canApply()) {
      this.setStatus({ kind: "waiting" });
      return;
    }
    if (needsApply || needsUpload) {
      const startedAt = Date.now();
      // If a different device uploaded during the pull, reconcile its changes before publishing ours.
      const latest = backupHeads(await session.drive.listBackups()).map(({ id }) => id);
      if (this.session !== session) return;
      if (Date.now() - startedAt > DRIVE_REQUEST_TIMEOUT_MS
        || !sameData(headIds, latest) || !sameData(local, driveData(this.store.data))) {
        this.queued = true;
        return;
      }
      if (needsApply && !this.canApply()) {
        this.setStatus({ kind: "waiting" });
        return;
      }
    }
    if (needsApply) this.apply(merged.data);
    let saved = heads[0];
    if (needsUpload) {
      // Persist generated starter IDs before using them as the base for later offline edits.
      if (!this.store.hasLocalData) this.persist(this.store.data);
      // Each upload has its own file so simultaneous uploads cannot replace one another.
      saved = await session.drive.createBackup(JSON.stringify(merged.data), heads);
    }
    if (this.session !== session || !saved) return;
    this.review = undefined;
    this.saveCheckpoint(saved, merged.data);
    this.setStatus({ kind: "synced", at: Date.now() });
    if (needsUpload) {
      // The immediate parents are needed to merge overlapping uploads.
      await this.removeOlderBackups(session, backups, headIds, saved.createdAt);
    }
  }

  private async mergeBackups(
    drive: GoogleDrive,
    backups: DriveBackup[],
    heads: DriveBackup[],
    local: DriveData,
    choices: ReadonlyMap<string, SyncSide>,
  ): Promise<{ data: DriveData; online?: DriveData; conflicts: SyncConflict[] }> {
    if (!heads.length) return { data: local, conflicts: [] };
    const catalog = new Map(backups.map((item) => [item.id, item]));
    const checkpoint = this.checkpoint;
    const family = (id: string): Set<string> => ancestors(id, catalog);
    const primary = heads.find((head) => head.id === checkpoint?.id)
      ?? heads.find((head) => checkpoint && family(head.id).has(checkpoint.id))
      ?? heads.find((head) => checkpoint && head.roots.some((id) => checkpoint.roots.includes(id)))
      ?? heads[0]!;
    const snapshots = new Map<string, DriveData>();
    if (checkpoint) snapshots.set(checkpoint.id, checkpoint.data);
    const read = async (id: string): Promise<DriveData> => {
      const known = snapshots.get(id);
      if (known) return known;
      const item = catalog.get(id);
      if (!item) throw new Error("Google Drive backup was missing.");
      const data = readDriveData(await drive.downloadBackup(item));
      snapshots.set(id, data);
      return data;
    };
    const merge = (
      head: DriveBackup, base: MergedBase | undefined, online: DriveData, here: DriveData, used: boolean,
    ) => {
      const prefix = `${head.id}/`;
      const scoped = new Map([...choices].filter(([key]) => key.startsWith(prefix))
        .map(([key, side]) => [key.slice(prefix.length), side]));
      const result = mergeDriveData(base?.data, online, here, used, scoped, base?.unresolved);
      const conflicts = result.conflicts.map((conflict) => ({ ...conflict, key: prefix + conflict.key }));
      return { ...result, conflicts };
    };

    const sharedBase = async (left: Set<string>, right: Set<string>): Promise<MergedBase | undefined> => {
      const shared = [...right].filter((id) => left.has(id) && (catalog.has(id) || snapshots.has(id)));
      const older = new Set(shared.flatMap((id) => [...family(id)].slice(1)));
      const latestShared = shared.filter((id) => !older.has(id)).sort();
      let combined: MergedBase | undefined;
      const included = new Set<string>();
      // Overlapping merges can share several latest parents, so combine them before comparing edits.
      for (const id of latestShared) {
        const data = await read(id);
        const related = family(id);
        if (combined) {
          const earlier = await sharedBase(included, related);
          const result = mergeDriveData(earlier?.data, data, combined.data, true, new Map(), earlier?.unresolved);
          combined = {
            data: result.data,
            unresolved: new Set([...(combined.unresolved ?? []), ...result.conflicts.map((conflict) => conflict.key)]),
          };
        } else {
          combined = { data };
        }
        for (const ancestor of related) included.add(ancestor);
      }
      return combined;
    };

    const online = await read(primary.id);
    const base = checkpoint && primary.roots.some((id) => checkpoint.roots.includes(id)) ? checkpoint : undefined;
    let result = merge(primary, base, online, local, this.store.hasLocalData);
    const included = family(primary.id);
    for (const head of heads) {
      if (result.conflicts.length) break;
      if (head === primary) continue;
      const related = family(head.id);
      result = merge(head, await sharedBase(included, related), await read(head.id), result.data, true);
      for (const id of related) included.add(id);
    }
    return { ...result, online };
  }

  private async removeOlderBackups(
    session: Session, backups: DriveBackup[], keep: readonly string[], latestCreatedAt: number,
  ): Promise<void> {
    // Another device can still be uploading from a recently superseded backup.
    const takeBefore = latestCreatedAt - SUPERSEDED_BACKUP_GRACE_MS;
    const superseded = new Set(backups
      .filter(({ createdAt }) => createdAt <= takeBefore)
      .flatMap(({ parents }) => parents));
    const older = backups.filter(({ id }) => superseded.has(id) && !keep.includes(id));
    const remaining = new Set(backups.map(({ id }) => id));
    try {
      while (this.session === session) {
        // Removing ancestors first keeps remaining old files from looking like independent backups after a failure.
        const item = older.find(({ id, parents }) => remaining.has(id) && parents.every((id) => !remaining.has(id)));
        if (!item) break;
        await session.drive.deleteBackup(item);
        remaining.delete(item.id);
      }
    } catch (error) {
      if (this.session === session) log.warn("Couldn't remove an older Google Drive backup", error);
    }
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
    this.persist(next);
    this.onApply();
  }

  private persist(data: AppData): void {
    this.applying = true;
    try {
      this.store.data = data;
      this.store.save();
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
      if (typeof value.id !== "string" || !stringIds(value.roots) || !value.roots.length) return undefined;
      return { ...value, data: validateDriveData(value.data) };
    } catch (error) {
      log.warn("Couldn't read the last Google Drive sync", error);
      return undefined;
    }
  }

  private saveCheckpoint(file: DriveBackup, data: DriveData): void {
    if (this.checkpoint?.id === file.id) return;
    this.checkpoint = { id: file.id, roots: file.roots, data };
    if (!this.store.lastSaveSucceeded) return;
    try {
      this.storage.setItem(CHECKPOINT_KEY, JSON.stringify(this.checkpoint));
    } catch (error) {
      log.warn("Couldn't save the last Google Drive sync", error);
    }
  }
}

function backupHeads(backups: DriveBackup[]): DriveBackup[] {
  const superseded = new Set(backups.flatMap(({ parents }) => parents));
  const heads = backups.filter(({ id }) => !superseded.has(id)).sort((a, b) => a.id < b.id ? -1 : 1);
  if (backups.length && !heads.length) throw new Error("Google Drive has no current backup.");
  return heads;
}

function ancestors(id: string, catalog: ReadonlyMap<string, DriveBackup>): Set<string> {
  const known = new Set([id]);
  for (const item of known) {
    for (const parent of catalog.get(item)?.parents ?? []) known.add(parent);
  }
  return known;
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
