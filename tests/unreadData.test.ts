// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MINIMAL_BACKUP } from "../src/model/backupExample";
import { partlyBrokenSavedData } from "./fixtures/backups";
import { UnreadDataSteps } from "./steps/unreadData";

describe("opening the app over saved data it can't read in full", () => {
  let app: UnreadDataSteps;

  beforeEach(() => {
    app = new UnreadDataSteps();
  });

  afterEach(() => {
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  it("tells the user what was kept and exports the details with a copy of the saved data", async () => {
    const saved = JSON.stringify(partlyBrokenSavedData);
    app.openAppWithSavedData(saved);
    app.expectNotice("Everything else was loaded. The error log in Settings lists the details and keeps a copy of the saved data.");

    const file = await app.exportErrorLog();
    expect(file).toContain("settings.defaultRestSec: Expected a finite number. Used the default.");
    expect(file).toContain("plans[0].days[1].id: Expected text. Skipped plans[0].days[1].");
    expect(file.endsWith(`Saved data that couldn't be read:\n${saved}`)).toBe(true);
  });

  it("tells the user the app started with the preset plans when nothing can be read", () => {
    app.openAppWithSavedData('{"version":5,"exercises":[');
    app.expectNotice("The app started with the preset plans. The error log in Settings lists the details and keeps a copy of the saved data.");
  });

  it("opens without a dialog when all saved data can be read", () => {
    app.openAppWithSavedData(MINIMAL_BACKUP);
    app.expectNoNotice();
  });
});
