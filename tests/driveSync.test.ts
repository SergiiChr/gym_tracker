// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { openBackup, cloudData, workoutLog } from "./driveSyncSteps";

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
  document.head.querySelectorAll("script").forEach((script) => script.remove());
});

describe("Backup & restore with Google Drive", () => {
  it("creates a private backup and updates it automatically after a local edit", async () => {
    const backup = openBackup(cloudData());
    await backup.connect();
    expect(backup.online().plans[0]?.name).toBe("Training plan");

    backup.changeLocalPlan("Updated training plan");

    await vi.waitFor(() => expect(backup.online().plans[0]?.name).toBe("Updated training plan"), { timeout: 3500 });
  });

  it("loads the online library on an untouched device without duplicating the starter plans", async () => {
    const backup = openBackup(undefined, cloudData());

    await backup.connect();

    expect((await backup.exported()).plans.map((plan) => plan.name)).toEqual(["Training plan"]);
  });

  it("pulls and combines finished workouts without uploading an unfinished workout", async () => {
    const online = cloudData();
    online.history = [workoutLog("online-workout", 20)];
    const local = cloudData();
    local.history = [workoutLog("local-workout", 10)];
    local.activeWorkout = { ...workoutLog("in-progress", 30), finishedAt: null };
    const backup = openBackup(local, online);

    await backup.connect();

    expect(backup.online().history.map((workout) => workout.id)).toEqual(["online-workout", "local-workout"]);
    expect(backup.online().activeWorkout).toBeNull();
    const exported = await backup.exported();
    expect(exported.history.map((workout) => workout.id)).toEqual(["online-workout", "local-workout"]);
    expect(exported.activeWorkout?.id).toBe("in-progress");
  });

  it("shows both names before replacing a plan changed online and locally", async () => {
    const backup = openBackup(cloudData(), cloudData());
    await backup.connect();
    backup.changeLocalPlan("Local plan");
    backup.changeOnlinePlan("Online plan");

    await backup.sync("Review conflict");
    backup.click("Review conflict");
    expect(document.querySelector("dialog")?.textContent).toContain("Local plan");
    expect(document.querySelector("dialog")?.textContent).toContain("Online plan");
    expect(backup.online().plans[0]?.name).toBe("Online plan");

    backup.click("Keep Local");
    await backup.waitFor("Last synced");
    expect(backup.online().plans[0]?.name).toBe("Local plan");
    expect((await backup.exported()).plans[0]?.name).toBe("Local plan");
  });

  it("pauses when the online plan changes between the pull and upload", async () => {
    const backup = openBackup(cloudData(), cloudData());
    await backup.connect();
    backup.changeLocalPlan("Local plan");
    backup.changeOnlinePlanDuringNextSync("Just uploaded on another device");

    await backup.sync("Review conflict");

    expect(backup.online().plans[0]?.name).toBe("Just uploaded on another device");
    expect((await backup.exported()).plans[0]?.name).toBe("Local plan");
  });

  it("keeps both sets of finished workouts when an existing device picks the Online plan library", async () => {
    const online = cloudData();
    online.plans[0]!.name = "Online plan library";
    online.history = [workoutLog("online-workout", 20)];
    const local = cloudData();
    local.plans[0]!.name = "Local plan library";
    local.history = [workoutLog("local-workout", 10)];
    const backup = openBackup(local, online);

    await backup.connect("Review conflict");
    backup.click("Review conflict");
    expect(document.querySelector("dialog")?.textContent).toContain("Plan library and settings");
    backup.click("Keep Online");
    await backup.waitFor("Last synced");

    const exported = await backup.exported();
    expect(exported.plans.map((plan) => plan.name)).toEqual(["Online plan library"]);
    expect(exported.history.map((workout) => workout.id)).toEqual(["online-workout", "local-workout"]);
    expect(backup.online().history.map((workout) => workout.id)).toEqual(["online-workout", "local-workout"]);
  });
});
