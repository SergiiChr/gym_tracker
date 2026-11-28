// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { convertData } from "../src/model/units";
import { cloudData, squat, workoutLog } from "./fixtures/driveSync";
import { DriveSyncSteps } from "./steps/driveSync";

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
  document.head.querySelectorAll("script").forEach((script) => script.remove());
});

describe("Backup & restore with Google Drive", () => {
  it("creates a private backup and updates it automatically after a local edit", async () => {
    const backup = new DriveSyncSteps(cloudData());
    await backup.connect();
    expect(backup.online().plans[0]?.name).toBe("Training plan");

    backup.changeLocalPlan("Updated training plan");

    await vi.waitFor(() => expect(backup.online().plans[0]?.name).toBe("Updated training plan"), { timeout: 3500 });
  });

  it("loads the online library on an untouched device without duplicating the starter plans", async () => {
    const backup = new DriveSyncSteps(undefined, cloudData());

    await backup.connect();

    expect((await backup.exported()).plans.map((plan) => plan.name)).toEqual(["Training plan"]);
  });

  it("keeps the original starter plans when a device trains offline after its first backup", async () => {
    const backup = new DriveSyncSteps(undefined);
    await backup.connect();
    const planIds = backup.online().plans.map(({ id }) => id);

    backup.reload();
    backup.recordLocalWorkout(workoutLog("offline-workout", 10));
    await backup.connect();

    expect(backup.online().plans.map(({ id }) => id)).toEqual(planIds);
    expect(backup.online().history.map(({ id }) => id)).toEqual(["offline-workout"]);
  });

  it("recovers an unreadable local workout from Drive without deleting the Drive copy", async () => {
    const data = cloudData();
    const workout = workoutLog("finished-workout", 10);
    data.history = [workout];
    const backup = new DriveSyncSteps(data, data);
    await backup.connect();

    const damaged = { ...data, history: [{ ...workout, startedAt: "unreadable" }] };
    backup.reload(false, JSON.stringify(damaged));
    await backup.connect();

    expect(backup.online().history.map(({ id }) => id)).toEqual(["finished-workout"]);
    expect((await backup.exported()).history.map(({ id }) => id)).toEqual(["finished-workout"]);
  });

  it("pulls and combines finished workouts without uploading an unfinished workout", async () => {
    const online = cloudData();
    online.history = [workoutLog("online-workout", 20)];
    const local = cloudData();
    local.history = [workoutLog("local-workout", 10)];
    local.activeWorkout = { ...workoutLog("in-progress", 30), finishedAt: null };
    const backup = new DriveSyncSteps(local, online);

    await backup.connect();

    expect(backup.online().history.map((workout) => workout.id)).toEqual(["online-workout", "local-workout"]);
    expect(backup.online().activeWorkout).toBeNull();
    const exported = await backup.exported();
    expect(exported.history.map((workout) => workout.id)).toEqual(["online-workout", "local-workout"]);
    expect(exported.activeWorkout?.id).toBe("in-progress");
  });

  it("shows both names before replacing a plan changed online and locally", async () => {
    const backup = new DriveSyncSteps(cloudData(), cloudData());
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
    const backup = new DriveSyncSteps(cloudData(), cloudData());
    await backup.connect();
    backup.changeLocalPlan("Local plan");
    backup.changeOnlinePlanDuringNextSync("Just uploaded on another device");

    await backup.sync("Review conflict");

    expect(backup.online().plans[0]?.name).toBe("Just uploaded on another device");
    expect((await backup.exported()).plans[0]?.name).toBe("Local plan");
  });

  it("combines workouts when both devices publish from the same backup at the same time", async () => {
    const backup = new DriveSyncSteps(cloudData(), cloudData());
    await backup.connect();
    backup.recordLocalWorkout(workoutLog("local-workout", 10));
    backup.recordOnlineWorkoutDuringNextUpload(workoutLog("online-workout", 20));

    await backup.sync();
    await backup.sync();

    expect(backup.online().history.map((workout) => workout.id)).toEqual(["online-workout", "local-workout"]);
    expect((await backup.exported()).history.map((workout) => workout.id)).toEqual(["online-workout", "local-workout"]);
  });

  it("loads both overlapping workouts on a new device even after the publishing device closes", async () => {
    const backup = new DriveSyncSteps(cloudData(), cloudData());
    await backup.connect();
    backup.recordLocalWorkout(workoutLog("local-workout", 10));
    backup.recordOnlineWorkoutDuringNextUpload(workoutLog("online-workout", 20));
    await backup.sync();

    backup.reload(true);
    await backup.connect();

    expect((await backup.exported()).history.map(({ id }) => id)).toEqual(["online-workout", "local-workout"]);
  });

  it("keeps workouts from both devices when they create their first backups at the same time", async () => {
    const local = cloudData();
    local.history = [workoutLog("local-workout", 10)];
    const backup = new DriveSyncSteps(local);
    backup.recordOnlineWorkoutDuringNextUpload(workoutLog("online-workout", 20));
    await backup.connect();

    backup.reload(true);
    await backup.connect();

    expect(backup.online().history.map(({ id }) => id)).toEqual(["online-workout", "local-workout"]);
  });

  it("keeps a workout deletion when overlapping uploads share two earlier backups", async () => {
    const backup = new DriveSyncSteps(undefined);
    const data = cloudData();
    const base = backup.seedOnlineBackup(data);
    const first = workoutLog("first-workout", 10);
    const deleted = workoutLog("deleted-workout", 20);
    const newest = workoutLog("newest-workout", 30);
    const left = backup.seedOnlineBackup({ ...data, history: [first] }, [base]);
    const right = backup.seedOnlineBackup({ ...data, history: [deleted] }, [base]);
    backup.seedOnlineBackup({ ...data, history: [first] }, [left, right]);
    backup.seedOnlineBackup({ ...data, history: [newest, deleted, first] }, [left, right]);

    await backup.connect();

    expect(backup.online().history.map(({ id }) => id)).toEqual(["newest-workout", "first-workout"]);
    expect((await backup.exported()).history.map(({ id }) => id)).toEqual(["newest-workout", "first-workout"]);
  });

  it("shows both target rep values in a settings conflict even when auto-increment is off", async () => {
    const data = cloudData();
    data.settings.increment.enabled = false;
    const backup = new DriveSyncSteps(data, data);
    await backup.connect();
    backup.editLocal((local) => void (local.settings.increment.targetReps = 9));
    backup.editOnline((online) => void (online.settings.increment.targetReps = 7));

    await backup.sync("Review conflict");
    backup.click("Review conflict");

    expect(document.querySelector("dialog")?.textContent).toContain("7 reps");
    expect(document.querySelector("dialog")?.textContent).toContain("9 reps");
  });

  it("shows different exercise weights when the plan libraries otherwise look alike", async () => {
    const online = cloudData();
    online.exercises = [squat(65)];
    const local = cloudData();
    local.exercises = [squat(80)];
    const backup = new DriveSyncSteps(local, online);

    await backup.connect("Review conflict");
    backup.click("Review conflict");

    expect(document.querySelector("dialog")?.textContent).toContain("65 kg");
    expect(document.querySelector("dialog")?.textContent).toContain("80 kg");
  });

  it("distinguishes same-name exercises when resolving conflicting plan edits", async () => {
    const data = cloudData();
    data.exercises = [{ ...squat(80), id: "squat-80" }, { ...squat(100), id: "squat-100" }];
    const backup = new DriveSyncSteps(data, data);
    await backup.connect();
    backup.editOnline((online) => void (online.plans[0]!.days[0]!.slots = [["squat-80"]]));
    backup.editLocal((local) => void (local.plans[0]!.days[0]!.slots = [["squat-100"]]));

    await backup.sync("Review conflict");
    backup.click("Review conflict");

    expect(document.querySelector("dialog")?.textContent).toContain("80 kg");
    expect(document.querySelector("dialog")?.textContent).toContain("100 kg");
  });

  it("asks which exercise increment to keep when only one device switched units", async () => {
    const data = cloudData();
    data.exercises = [squat(60)];
    const backup = new DriveSyncSteps(data, data);
    await backup.connect();
    backup.editLocal((local) => {
      convertData(local, "lbs");
      local.exercises[0]!.increment!.step = 10;
    });
    backup.editOnline((online) => void (online.exercises[0]!.increment!.step = 1));

    await backup.sync("Review conflict");
    backup.click("Review conflict");
    expect(document.querySelector("dialog")?.textContent).toContain("2.5 lbs step");
    expect(document.querySelector("dialog")?.textContent).toContain("10 lbs step");
    backup.click("Keep Online");
    await backup.waitFor("Last synced");

    const { settings, exercises } = await backup.exported();
    expect(settings.unit).toBe("lbs");
    expect(exercises[0]?.increment?.step).toBe(2.5);
  });

  it("accepts a new online default plan after reopening without inventing a local edit", async () => {
    const data = cloudData();
    data.plans.push({ id: "second-plan", name: "Second plan", mode: "fixed", days: [] });
    data.defaultPlanId = null;
    const backup = new DriveSyncSteps(data, data);
    await backup.connect();

    backup.reload();
    backup.editOnline((online) => void (online.defaultPlanId = "second-plan"));
    await backup.connect();

    expect((await backup.exported()).defaultPlanId).toBe("second-plan");
  });

  it("keeps working weights and logged weights exactly when the user declines an online unit change", async () => {
    const data = cloudData();
    data.exercises = [squat(10.25)];
    data.history = [workoutLog("finished-workout", 10, 10.25)];
    const backup = new DriveSyncSteps(data, data);
    await backup.connect();
    backup.editOnline((online) => convertData(online, "lbs"));
    backup.editLocal((local) => void (local.settings.defaultSets = 6));

    await backup.sync("Review conflict");
    backup.click("Review conflict");
    backup.click("Keep Local");
    await backup.waitFor("Last synced");

    const saved = await backup.exported();
    expect(saved.settings.unit).toBe("kg");
    expect(saved.exercises[0]?.schemes.fixed[0]?.weight).toBe(10.25);
    expect(saved.history[0]?.exercises[0]?.sets[0]?.weight).toBe(10.25);
  });

  it("keeps both sets of finished workouts when an existing device picks the Online plan library", async () => {
    const online = cloudData();
    online.plans[0]!.name = "Online plan library";
    online.history = [workoutLog("online-workout", 20)];
    const local = cloudData();
    local.plans[0]!.name = "Local plan library";
    local.history = [workoutLog("local-workout", 10)];
    const backup = new DriveSyncSteps(local, online);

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
