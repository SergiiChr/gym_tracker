import { describe, expect, it } from "vitest";
import { addPresets } from "../src/model/presets";
import { MINIMAL_BACKUP } from "../src/model/backupExample";
import { MemoryStorage, Store } from "../src/services/Store";
import { activeWorkoutBackup, partlyBrokenSavedData, version1Backup, version2Backup, version3Backup, version4Backup } from "./fixtures/backups";

describe("Store", () => {
  it("starts with presets and persists changes", () => {
    const storage = new MemoryStorage();
    const store = new Store(storage);
    expect(store.data.plans.map((p) => p.name)).toEqual(["My preset", "5×5 A/B", "HIT 4-day split", "Full body A/B/C"]);
    store.data.settings.defaultReps = 8;
    store.save();
    expect(new Store(storage).data.settings.defaultReps).toBe(8);
  });

  it("removes a deleted exercise from every day", () => {
    const store = new Store(new MemoryStorage());
    const squat = store.data.exercises.find((e) => e.name === "Squat")!;
    store.deleteExercise(squat.id);
    const ids = store.data.plans.flatMap((p) => p.days.flatMap((d) => d.slots.flat()));
    expect(ids).not.toContain(squat.id);
  });

  it("removes a deleted exercise from its group and drops emptied slots", () => {
    const store = new Store(new MemoryStorage());
    const day = store.data.plans.find((p) => p.name === "Full body A/B/C")!.days[2]!;
    const [hackSquat, legPress] = day.slots[0]!;
    store.deleteExercise(hackSquat!);
    expect(day.slots[0]).toEqual([legPress]);
    store.deleteExercise(legPress!);
    expect(day.slots).toHaveLength(8);
  });

  it("moves the default to another plan when the default is deleted", () => {
    const store = new Store(new MemoryStorage());
    const [first, second] = store.data.plans;
    store.deletePlan(first!.id);
    expect(store.data.defaultPlanId).toBe(second!.id);
  });

  it("reuses existing exercises when presets are added again", () => {
    const store = new Store(new MemoryStorage());
    const count = store.data.exercises.length;
    addPresets(store.data);
    expect(store.data.exercises.length).toBe(count);
    expect(store.data.plans.length).toBe(4);
    const squatIds = new Set(store.data.exercises.filter((e) => e.name === "Squat").map((e) => e.id));
    expect(squatIds.size).toBe(1);
    expect(store.data.plans[1]?.days[0]?.slots).toContainEqual([[...squatIds][0]]);
  });

  it("restores a version 1 exercise in both logging styles", () => {
    const store = new Store(new MemoryStorage());
    store.importJson(JSON.stringify(version1Backup));

    expect(store.exercise("squat")?.schemes).toEqual({
      fixed: [{ reps: 5, weight: 60 }],
      perSet: [{ reps: 5, weight: 60 }],
    });
    expect(store.plan("p")?.days[0]?.slots).toEqual([["squat"], ["missing"]]);
  });

  it("imports the minimal example with defaults filled in", () => {
    const store = new Store(new MemoryStorage());
    store.importJson(MINIMAL_BACKUP);
    const [squat] = store.data.exercises;
    expect(squat?.schemes.perSet).toEqual([{ reps: 5, weight: 60 }]);
    expect(squat?.restSec).toBe(180);
    expect(store.data.defaultPlanId).toBe("plan1");
    expect(store.data.settings.unit).toBe("kg");
    expect(store.data.history).toEqual([]);
  });

  it("rejects malformed backup fields without replacing current or saved data", () => {
    const storage = new MemoryStorage();
    const store = new Store(storage);
    store.importJson(MINIMAL_BACKUP);
    const invalid = JSON.stringify({
      version: 5,
      exercises: [],
      plans: [{ id: "plan2", name: "Broken plan", days: [{ id: "dayB", name: "Day B", slots: ["squat"] }] }],
    });

    expect(() => store.importJson(invalid)).toThrow();
    expect(store.plan("plan1")?.name).toBe("My plan");
    expect(new Store(storage).plan("plan1")?.name).toBe("My plan");
  });

  it("loads what it can from saved data and keeps a copy of the original", () => {
    const storage = new MemoryStorage();
    const saved = JSON.stringify(partlyBrokenSavedData);
    storage.setItem("gym-tracker", saved);
    const store = new Store(storage);

    expect(store.unread).toBe("part");
    expect(store.unreadCopy()).toBe(saved);
    expect(store.data.settings.defaultRestSec).toBe(180);
    expect(store.exercise("squat")?.schemes).toEqual({ fixed: [{ reps: 5, weight: 60 }], perSet: [{ reps: 5, weight: 60 }] });
    expect(store.exercise("bench")?.name).toBe("Exercise");
    expect(store.plan("p")?.days).toEqual([{ id: "a", name: "A", slots: [["squat"], ["bench"], []] }]);
    expect(store.data.history.map((workout) => workout.id)).toEqual(["w1"]);

    store.save();
    expect(new Store(storage).unread).toBeNull();
  });

  it("starts from presets and keeps a copy when saved data can't be read at all", () => {
    const storage = new MemoryStorage();
    storage.setItem("gym-tracker", '{"version":5,"exercises":[');
    const store = new Store(storage);

    expect(store.unread).toBe("all");
    expect(store.unreadCopy()).toBe('{"version":5,"exercises":[');
    expect(store.defaultPlan()?.name).toBe("5×5 A/B");
  });

  it("keeps only the newest copy of unread saved data until it is cleared", () => {
    const storage = new MemoryStorage();
    storage.setItem("gym-tracker", "first");
    new Store(storage);
    storage.setItem("gym-tracker", '{"version":99}');
    const store = new Store(storage);

    expect(store.unreadCopy()).toBe('{"version":99}');
    store.clearUnreadCopy();
    expect(store.unreadCopy()).toBeNull();
  });

  it.each([-1, 0.5])("rejects an active workout with an invalid planned-set index of %s", (planIndex) => {
    const storage = new MemoryStorage();
    const store = new Store(storage);
    store.importJson(JSON.stringify(activeWorkoutBackup));
    const invalid = structuredClone(activeWorkoutBackup);
    invalid.activeWorkout.exercises[0]!.sets[0]!.planIndex = planIndex;

    expect(() => store.importJson(JSON.stringify(invalid))).toThrow();
    expect(store.data.activeWorkout?.exercises[0]?.sets[0]?.planIndex).toBe(0);
    expect(new Store(storage).data.activeWorkout?.exercises[0]?.sets[0]?.planIndex).toBe(0);
  });

  it("keeps an explicitly cleared default plan when restoring a backup", () => {
    const storage = new MemoryStorage();
    const store = new Store(storage);
    store.importJson(MINIMAL_BACKUP);
    store.data.defaultPlanId = null;
    store.save();

    expect(new Store(storage).data.defaultPlanId).toBeNull();
  });

  it("restores completed and unfinished sets from a version 2 workout", () => {
    const store = new Store(new MemoryStorage());
    store.importJson(JSON.stringify(version2Backup));

    expect(store.data.history[0]?.exercises[0]?.sets).toEqual([
      { targetReps: 5, reps: 5, weight: 60, done: true, planIndex: 0 },
      { targetReps: 5, reps: 5, weight: 60, done: false, planIndex: 1 },
    ]);
  });

  it("restores version 3 plans with each exercise in its own slot", () => {
    const store = new Store(new MemoryStorage());
    store.importJson(JSON.stringify(version3Backup));

    expect(store.plan("p")?.days[0]).toEqual({ id: "d", name: "Day", slots: [["squat"], ["missing"]] });
  });

  it("fills in missing rep ranges in version 4 Full body A/B/C plans", () => {
    const store = new Store(new MemoryStorage());
    store.importJson(JSON.stringify(version4Backup));

    expect(store.exercise("hack-squat")?.schemes.fixed).toEqual([
      { reps: 6, maxReps: 10, weight: 80 },
      { reps: 6, maxReps: 10, weight: 80 },
    ]);
    expect(store.exercise("lateral-raise")?.schemes.fixed).toEqual([{ reps: 15, maxReps: 25, weight: 8 }]);
    expect(store.exercise("hack-squat")?.schemes.perSet).toEqual([
      { reps: 6, maxReps: 10, weight: 80 },
      { reps: 6, maxReps: 10, weight: 80 },
    ]);
  });

  it("moves edited weights and settings to another browser using a backup", () => {
    const original = new Store(new MemoryStorage());
    original.importJson(MINIMAL_BACKUP);
    original.data.settings.defaultRestSec = 90;
    original.exercise("squat")!.schemes.perSet[0]!.weight = 75;

    const restored = new Store(new MemoryStorage());
    restored.importJson(original.exportJson());

    expect(restored.data.settings.defaultRestSec).toBe(90);
    expect(restored.exercise("squat")?.schemes.fixed).toEqual([{ reps: 5, weight: 60 }]);
    expect(restored.exercise("squat")?.schemes.perSet).toEqual([{ reps: 5, weight: 75 }]);
  });
});
