import { expect, vi } from "vitest";
import type { AppData, WorkoutLog } from "../../src/model/types";
import { GoogleDriveSync } from "../../src/services/GoogleDriveSync";
import { MemoryStorage, Store } from "../../src/services/Store";
import { App } from "../../src/ui/App";
import { Router } from "../../src/ui/Router";
import { BackupScreen } from "../../src/ui/screens/BackupScreen";
import { cloudData } from "../fixtures/driveSync";

const SCOPE = "https://www.googleapis.com/auth/drive.appdata";
const BACKUP_ID = "gym-tracker-on-drive";

interface SimulatedBackup {
  id: string;
  createdTime: string;
  parents: string[];
  roots: string[];
  data: AppData;
}

/**
 * Backup & restore on this device, with Google sign-in and Google Drive simulated.
 * Edits named "online" stand for uploads from another device.
 */
export class DriveSyncSteps {
  private revision = 1;
  private readonly files = new Map<string, SimulatedBackup>();
  private latest: SimulatedBackup | undefined;
  private overlappingWorkout: WorkoutLog | undefined;
  private planNameAfterListing: string | undefined;
  private readonly root = document.createElement("div");
  private readonly router = new Router(this.root);
  private storage = new MemoryStorage();
  private store = new Store(this.storage);
  private drive: GoogleDriveSync;
  private app: App;

  constructor(local: AppData | undefined, initialOnline?: AppData) {
    if (initialOnline) this.publish(structuredClone(initialOnline), [], [], BACKUP_ID);
    vi.stubGlobal("fetch", (input: string, options?: RequestInit) => Promise.resolve(this.answer(input, options)));
    vi.stubGlobal("google", {
      accounts: { oauth2: {
        initTokenClient: (config: { scope: string; callback: (response: object) => void }) => {
          expect(config.scope).toBe(SCOPE);
          return {
            requestAccessToken: () => config.callback({
              access_token: "simulated-token", expires_in: 3600, scope: SCOPE,
            }),
          };
        },
      } },
    });
    if (local) this.store.importJson(JSON.stringify(local));
    document.body.replaceChildren(this.root);
    this.drive = this.openSync();
    this.app = new App(this.store, this.router, this.drive);
    this.router.add("/", () => new BackupScreen(this.app));
    this.router.render();
  }

  async waitFor(text: string): Promise<void> {
    await vi.waitFor(() => expect(this.root.textContent).toContain(text), { timeout: 3500 });
  }

  click(text: string): void {
    const button = [...document.querySelectorAll<HTMLElement>("button, .row-title")].find((item) =>
      (item.querySelector(".sheet-item-text > span") ?? item).textContent?.trim() === text);
    if (!button) throw new Error(`Can't click "${text}". The screen shows "${document.body.textContent}".`);
    button.click();
  }

  async connect(next = "Last synced"): Promise<void> {
    await this.waitFor("Connect Google Drive");
    this.click("Connect Google Drive");
    await this.waitFor(next);
  }

  async sync(next = "Last synced"): Promise<void> {
    this.click("Sync now");
    await this.waitFor(next);
  }

  /** Closes and reopens the app, optionally on a fresh device or over the given saved data. */
  reload(fresh = false, savedData?: string): void {
    this.drive.disconnect();
    if (fresh) this.storage = new MemoryStorage();
    if (savedData !== undefined) this.storage.setItem("gym-tracker", savedData);
    this.store = new Store(this.storage);
    this.drive = this.openSync();
    this.app = new App(this.store, this.router, this.drive);
    this.router.render();
  }

  changeLocalPlan(name: string): void {
    this.editLocal((data) => void (data.plans[0]!.name = name));
  }

  editLocal(edit: (data: AppData) => void): void {
    edit(this.store.data);
    this.store.save();
  }

  recordLocalWorkout(log: WorkoutLog): void {
    this.editLocal((data) => void data.history.unshift(log));
  }

  changeOnlinePlan(name: string): void {
    this.editOnline((data) => void (data.plans[0]!.name = name));
  }

  editOnline(edit: (data: AppData) => void): void {
    if (!this.latest) throw new Error("There is no Google Drive backup to edit.");
    const data = structuredClone(this.latest.data);
    edit(data);
    this.publish(data, [this.latest.id], this.latest.roots);
  }

  /** Uploads a backup made from `parents` as another device would, and returns its ID. */
  seedOnlineBackup(data: AppData, parents: string[] = []): string {
    const roots = [...new Set(parents.flatMap((id) => this.files.get(id)?.roots ?? []))];
    return this.publish(structuredClone(data), parents, roots).id;
  }

  /** Another device uploads this workout from the same backup just before this device's next upload. */
  recordOnlineWorkoutDuringNextUpload(log: WorkoutLog): void {
    this.overlappingWorkout = log;
  }

  /** Another device renames the plan right after this device next reads the list of backups. */
  changeOnlinePlanDuringNextSync(planName: string): void {
    this.planNameAfterListing = planName;
  }

  online(): AppData {
    if (!this.latest) throw new Error("No Google Drive backup has been uploaded.");
    return structuredClone(this.latest.data);
  }

  async exported(): Promise<AppData> {
    const capture = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:simulated-backup");
    const download = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    try {
      this.click("Export data");
      const blob = capture.mock.calls[0]?.[0];
      if (!(blob instanceof Blob)) throw new Error("Export data did not download a JSON file.");
      return JSON.parse(await blob.text()) as AppData;
    } finally {
      capture.mockRestore();
      download.mockRestore();
    }
  }

  private openSync(): GoogleDriveSync {
    return new GoogleDriveSync("simulated-client-id", this.store, this.storage, () => true, () => this.router.render());
  }

  private publish(
    data: AppData, parents: string[], roots: string[], id = `backup-${this.revision++}`,
  ): SimulatedBackup {
    this.latest = { id, createdTime: new Date().toISOString(), parents, roots: roots.length ? roots : [id], data };
    this.files.set(id, this.latest);
    return this.latest;
  }

  private answer(input: string, options?: RequestInit): Response {
    const url = new URL(input);
    const { method, body, headers } = options ?? {};
    expect(url.origin).toBe("https://www.googleapis.com");
    expect(new Headers(headers).get("Authorization")).toBe("Bearer simulated-token");
    const id = decodeURIComponent(url.pathname.split("/").at(-1)!);
    if (method === "DELETE") return new Response(null, { status: this.files.delete(id) ? 204 : 404 });
    if (method === "POST") {
      expect(url.pathname).toBe("/upload/drive/v3/files");
      expect(url.searchParams.get("uploadType")).toBe("multipart");
      const boundary = new Headers(headers).get("Content-Type")?.split("boundary=")[1];
      const parts = String(body).split(`--${boundary}`);
      const requested = JSON.parse(parts[1]!.split("\r\n\r\n")[1]!);
      expect(requested.name).toBe("gym-tracker-backup.json");
      expect(requested.parents).toEqual(["appDataFolder"]);
      const { parents, roots } = JSON.parse(requested.description) as Pick<SimulatedBackup, "parents" | "roots">;
      if (this.overlappingWorkout) {
        const data = structuredClone(this.latest?.data ?? cloudData());
        data.history.unshift(this.overlappingWorkout);
        this.publish(data, parents, roots);
        this.overlappingWorkout = undefined;
      }
      const data = JSON.parse(parts[2]!.split("\r\n\r\n")[1]!) as AppData;
      return Response.json(metadata(this.publish(data, parents, roots)));
    }
    if (url.searchParams.get("alt") === "media") {
      const file = this.files.get(id);
      return file ? Response.json(file.data) : new Response(null, { status: 404 });
    }
    expect(url.searchParams.get("spaces")).toBe("appDataFolder");
    const listing = Response.json({ files: [...this.files.values()].map(metadata) });
    if (this.planNameAfterListing !== undefined) {
      this.changeOnlinePlan(this.planNameAfterListing);
      this.planNameAfterListing = undefined;
    }
    return listing;
  }
}

function metadata({ id, parents, roots, createdTime }: SimulatedBackup) {
  return { id, createdTime, description: JSON.stringify({ parents, roots }) };
}
