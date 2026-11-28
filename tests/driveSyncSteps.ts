import { expect, vi } from "vitest";
import { emptyData } from "../src/model/presets";
import type { AppData, WorkoutLog } from "../src/model/types";
import { GoogleDriveSync } from "../src/services/GoogleDriveSync";
import { MemoryStorage, Store } from "../src/services/Store";
import { App } from "../src/ui/App";
import { Router } from "../src/ui/Router";
import { BackupScreen } from "../src/ui/screens/BackupScreen";

const SCOPE = "https://www.googleapis.com/auth/drive.appdata";
const BACKUP_ID = "gym-tracker-on-drive";

export function cloudData(): AppData {
  return {
    ...emptyData(),
    plans: [{ id: "plan", name: "Training plan", mode: "fixed", days: [{ id: "day", name: "Day A", slots: [] }] }],
    defaultPlanId: "plan",
  };
}

export function workoutLog(id: string, time: number): WorkoutLog {
  return {
    id, planId: "plan", planName: "Training plan", dayId: "day", dayName: "Day A", mode: "fixed",
    startedAt: time, finishedAt: time + 1, exercises: [],
  };
}

export function openBackup(local: AppData | undefined, initialOnline?: AppData) {
  let revision = 1;
  let online = structuredClone(initialOnline);
  let changeOnSecondList: { remaining: number; planName: string } | undefined;
  const changeOnlinePlan = (name: string): void => {
    if (!online?.plans[0]) throw new Error("There is no online plan to change.");
    online.plans[0].name = name;
    revision += 1;
  };
  vi.stubGlobal("fetch", async (input: string, options?: RequestInit) => {
    const url = new URL(input);
    const { method, body, headers } = options ?? {};
    expect(url.origin).toBe("https://www.googleapis.com");
    expect(new Headers(headers).get("Authorization")).toBe("Bearer simulated-token");
    const file = () => ({ id: BACKUP_ID, headRevisionId: String(revision) });
    if (method === "POST") {
      expect(url.pathname).toBe("/upload/drive/v3/files");
      expect(url.searchParams.get("uploadType")).toBe("multipart");
      const boundary = new Headers(headers).get("Content-Type")?.split("boundary=")[1];
      const parts = String(body).split(`--${boundary}`);
      const metadata = JSON.parse(parts[1]!.split("\r\n\r\n")[1]!);
      expect(metadata.name).toBe("gym-tracker-backup.json");
      expect(metadata.parents).toEqual(["appDataFolder"]);
      online = JSON.parse(parts[2]!.split("\r\n\r\n")[1]!) as AppData;
      revision += 1;
      return Response.json(file());
    }
    if (method === "PATCH") {
      expect(url.pathname).toBe(`/upload/drive/v3/files/${BACKUP_ID}`);
      online = JSON.parse(String(body)) as AppData;
      revision += 1;
      return Response.json(file());
    }
    if (url.searchParams.get("alt") === "media") {
      expect(url.pathname).toBe(`/drive/v3/files/${BACKUP_ID}`);
      return Response.json(online);
    }
    expect(url.searchParams.get("spaces")).toBe("appDataFolder");
    if (changeOnSecondList && --changeOnSecondList.remaining === 0) {
      changeOnlinePlan(changeOnSecondList.planName);
      changeOnSecondList = undefined;
    }
    return Response.json({ files: online ? [file()] : [] });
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

  const storage = new MemoryStorage();
  const store = new Store(storage);
  if (local) store.importJson(JSON.stringify(local));
  const root = document.createElement("div");
  document.body.replaceChildren(root);
  const router = new Router(root);
  const drive = new GoogleDriveSync("simulated-client-id", store, storage, () => true, () => router.render());
  const app = new App(store, router, drive);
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
    changeLocalPlan(name: string): void {
      store.data.plans[0]!.name = name;
      store.save();
    },
    changeOnlinePlan,
    changeOnlinePlanDuringNextSync(planName: string): void {
      changeOnSecondList = { remaining: 2, planName };
    },
    online: (): AppData => {
      if (!online) throw new Error("No Google Drive backup has been uploaded.");
      return structuredClone(online);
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
