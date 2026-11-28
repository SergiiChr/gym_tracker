import { expect, vi } from "vitest";
import { emptyData } from "../src/model/presets";
import type { AppData, Exercise, WorkoutLog } from "../src/model/types";
import { GoogleDriveSync } from "../src/services/GoogleDriveSync";
import { MemoryStorage, Store } from "../src/services/Store";
import { App } from "../src/ui/App";
import { Router } from "../src/ui/Router";
import { BackupScreen } from "../src/ui/screens/BackupScreen";

const SCOPE = "https://www.googleapis.com/auth/drive.appdata";
const BACKUP_ID = "gym-tracker-on-drive";

interface SimulatedBackup {
  id: string;
  createdTime: string;
  parents: string[];
  roots: string[];
  data: AppData;
}

export function cloudData(): AppData {
  return {
    ...emptyData(),
    plans: [{ id: "plan", name: "Training plan", mode: "fixed", days: [{ id: "day", name: "Day A", slots: [] }] }],
    defaultPlanId: "plan",
  };
}

export function workoutLog(id: string, time: number, weight?: number): WorkoutLog {
  return {
    id, planId: "plan", planName: "Training plan", dayId: "day", dayName: "Day A", mode: "fixed",
    startedAt: time, finishedAt: time + 1,
    exercises: weight === undefined ? [] : [{
      exerciseId: "squat", name: "Squat", bodyweight: false,
      sets: [{ reps: 5, targetReps: 5, weight, done: true, planIndex: 0 }],
    }],
  };
}

export function squat(weight: number, step = 2.5): Exercise {
  return {
    id: "squat", name: "Squat", bodyweight: false, restSec: 180,
    schemes: { fixed: [{ reps: 5, weight }], perSet: [{ reps: 5, weight }] },
    increment: { enabled: true, step, targetReps: 5 }, incrementLastSetOnly: false,
  };
}

export function openBackup(local: AppData | undefined, initialOnline?: AppData) {
  let revision = 1;
  const files = new Map<string, SimulatedBackup>();
  let latest: SimulatedBackup | undefined;
  const publish = (data: AppData, parents: string[], roots: string[], id = `backup-${revision++}`): SimulatedBackup => {
    latest = { id, createdTime: new Date().toISOString(), parents, roots: roots.length ? roots : [id], data };
    files.set(id, latest);
    return latest;
  };
  if (initialOnline) publish(structuredClone(initialOnline), [], [], BACKUP_ID);
  const metadata = ({ id, parents, roots, createdTime }: SimulatedBackup) =>
    ({ id, createdTime, description: JSON.stringify({ parents, roots }) });
  let overlappingWorkout: WorkoutLog | undefined;
  let changeOnSecondList: { remaining: number; planName: string } | undefined;
  const editOnline = (edit: (data: AppData) => void): void => {
    if (!latest) throw new Error("There is no Google Drive backup to edit.");
    const data = structuredClone(latest.data);
    edit(data);
    publish(data, [latest.id], latest.roots);
  };
  const changeOnlinePlan = (name: string): void => editOnline((data) => void (data.plans[0]!.name = name));
  vi.stubGlobal("fetch", async (input: string, options?: RequestInit) => {
    const url = new URL(input);
    const { method, body, headers } = options ?? {};
    expect(url.origin).toBe("https://www.googleapis.com");
    expect(new Headers(headers).get("Authorization")).toBe("Bearer simulated-token");
    const id = decodeURIComponent(url.pathname.split("/").at(-1)!);
    if (method === "DELETE") return new Response(null, { status: files.delete(id) ? 204 : 404 });
    if (method === "POST") {
      expect(url.pathname).toBe("/upload/drive/v3/files");
      expect(url.searchParams.get("uploadType")).toBe("multipart");
      const boundary = new Headers(headers).get("Content-Type")?.split("boundary=")[1];
      const parts = String(body).split(`--${boundary}`);
      const requested = JSON.parse(parts[1]!.split("\r\n\r\n")[1]!);
      expect(requested.name).toBe("gym-tracker-backup.json");
      expect(requested.parents).toEqual(["appDataFolder"]);
      const { parents, roots } = JSON.parse(requested.description) as Pick<SimulatedBackup, "parents" | "roots">;
      if (overlappingWorkout) {
        const data = structuredClone(latest?.data ?? cloudData());
        data.history.unshift(overlappingWorkout);
        publish(data, parents, roots);
        overlappingWorkout = undefined;
      }
      const data = JSON.parse(parts[2]!.split("\r\n\r\n")[1]!) as AppData;
      return Response.json(metadata(publish(data, parents, roots)));
    }
    if (url.searchParams.get("alt") === "media") {
      const file = files.get(id);
      return file ? Response.json(file.data) : new Response(null, { status: 404 });
    }
    expect(url.searchParams.get("spaces")).toBe("appDataFolder");
    if (changeOnSecondList && --changeOnSecondList.remaining === 0) {
      changeOnlinePlan(changeOnSecondList.planName);
      changeOnSecondList = undefined;
    }
    return Response.json({ files: [...files.values()].map(metadata) });
  });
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

  let storage = new MemoryStorage();
  let store = new Store(storage);
  if (local) store.importJson(JSON.stringify(local));
  const root = document.createElement("div");
  document.body.replaceChildren(root);
  const router = new Router(root);
  let drive = new GoogleDriveSync("simulated-client-id", store, storage, () => true, () => router.render());
  let app = new App(store, router, drive);
  router.add("/", () => new BackupScreen(app));
  router.render();

  const waitFor = async (text: string): Promise<void> => {
    await vi.waitFor(() => expect(root.textContent).toContain(text), { timeout: 3500 });
  };
  const click = (text: string): void => {
    const button = [...document.querySelectorAll<HTMLElement>("button, .row-title")].find((item) =>
      (item.querySelector(".sheet-item-text > span") ?? item).textContent?.trim() === text);
    if (!button) throw new Error(`Can't click "${text}". The screen shows "${document.body.textContent}".`);
    button.click();
  };
  return {
    waitFor,
    click,
    async connect(next = "Last synced"): Promise<void> {
      await waitFor("Connect Google Drive");
      click("Connect Google Drive");
      await waitFor(next);
    },
    async sync(next = "Last synced"): Promise<void> {
      click("Sync now");
      await waitFor(next);
    },
    reload(fresh = false, savedData?: string): void {
      drive.disconnect();
      if (fresh) storage = new MemoryStorage();
      if (savedData !== undefined) storage.setItem("gym-tracker", savedData);
      store = new Store(storage);
      drive = new GoogleDriveSync("simulated-client-id", store, storage, () => true, () => router.render());
      app = new App(store, router, drive);
      router.render();
    },
    changeLocalPlan(name: string): void {
      store.data.plans[0]!.name = name;
      store.save();
    },
    editLocal(edit: (data: AppData) => void): void {
      edit(store.data);
      store.save();
    },
    editOnline,
    seedOnlineBackup(data: AppData, parents: string[] = []): string {
      const roots = [...new Set(parents.flatMap((id) => files.get(id)?.roots ?? []))];
      return publish(structuredClone(data), parents, roots).id;
    },
    recordLocalWorkout(log: WorkoutLog): void {
      store.data.history.unshift(log);
      store.save();
    },
    recordOnlineWorkoutDuringNextUpload(log: WorkoutLog): void {
      overlappingWorkout = log;
    },
    changeOnlinePlan,
    changeOnlinePlanDuringNextSync(planName: string): void {
      changeOnSecondList = { remaining: 2, planName };
    },
    online: (): AppData => {
      if (!latest) throw new Error("No Google Drive backup has been uploaded.");
      return structuredClone(latest.data);
    },
    async exported(): Promise<AppData> {
      const capture = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:simulated-backup");
      const download = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
      try {
        click("Export data");
        const blob = capture.mock.calls[0]?.[0];
        if (!(blob instanceof Blob)) throw new Error("Export data did not download a JSON file.");
        return JSON.parse(await blob.text()) as AppData;
      } finally {
        capture.mockRestore();
        download.mockRestore();
      }
    },
  };
}
