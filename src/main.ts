import "./styles.css";
import { DRIVE_POLL_MS, GoogleDriveSync } from "./services/GoogleDriveSync";
import { log } from "./services/log";
import { browserStorage, Store } from "./services/Store";
import { App } from "./ui/App";
import { installTouchTooltips } from "./ui/components/tooltips";
import { reportUnreadData } from "./ui/errorLog";
import type { PlanMode } from "./model/types";
import { Router } from "./ui/Router";
import { BackupScreen } from "./ui/screens/BackupScreen";
import { DayEditScreen } from "./ui/screens/DayEditScreen";
import { ExerciseEditScreen } from "./ui/screens/ExerciseEditScreen";
import { ExercisesScreen } from "./ui/screens/ExercisesScreen";
import { GroupEditScreen } from "./ui/screens/GroupEditScreen";
import { HistoryDetailScreen } from "./ui/screens/HistoryDetailScreen";
import { HistoryScreen } from "./ui/screens/HistoryScreen";
import { HomeScreen } from "./ui/screens/HomeScreen";
import { PlanEditScreen } from "./ui/screens/PlanEditScreen";
import { PlansScreen } from "./ui/screens/PlansScreen";
import { SettingsScreen } from "./ui/screens/SettingsScreen";
import { StartScreen } from "./ui/screens/StartScreen";
import { TroubleshootingScreen } from "./ui/screens/TroubleshootingScreen";
import { WorkoutScreen } from "./ui/screens/WorkoutScreen";

// Installed first, so errors while loading data or drawing the first screen are caught too.
window.addEventListener("error", (e) => log.error(`Uncaught error on ${location.hash || "#/"}`, e.error ?? e.message));
window.addEventListener("unhandledrejection", (e) => log.error(`Unhandled rejection on ${location.hash || "#/"}`, e.reason));

const router = new Router(document.getElementById("app")!);
const storage = browserStorage();
const store = new Store(storage);
const driveClientId = import.meta.env.VITE_GOOGLE_DRIVE_CLIENT_ID?.trim();
const drive = driveClientId && location.origin !== "null"
  ? new GoogleDriveSync(driveClientId, store, storage, canApplyDriveData, () => router.render())
  : undefined;
const app = new App(store, router, drive);

function canApplyDriveData(): boolean {
  const path = location.hash.slice(1) || "/";
  const readsData = ["/", "/settings/backup", "/history", "/plans", "/exercises"].includes(path)
    || /^\/(?:finished|history)\/[^/]+$/.test(path);
  return readsData
    && !document.querySelector("dialog[open]");
}

if (drive) {
  const syncVisible = (): void => {
    if (!document.hidden && navigator.onLine) void drive.sync();
  };
  window.addEventListener("hashchange", syncVisible);
  window.addEventListener("online", syncVisible);
  document.addEventListener("visibilitychange", syncVisible);
  window.setInterval(syncVisible, DRIVE_POLL_MS);
}

router
  .add("/", () => new HomeScreen(app))
  .add("/start", () => new StartScreen(app))
  .add("/workout", () => new WorkoutScreen(app))
  .add("/history", () => new HistoryScreen(app))
  .add("/history/:id", (p) => new HistoryDetailScreen(app, p.id!))
  .add("/finished/:id", (p) => new HistoryDetailScreen(app, p.id!, true))
  .add("/plans", () => new PlansScreen(app))
  .add("/plans/:planId", (p) => new PlanEditScreen(app, p.planId!))
  .add("/plans/:planId/days/:dayId", (p) => new DayEditScreen(app, p.planId!, p.dayId!))
  .add("/plans/:planId/days/:dayId/exercises/:id", (p) => planExerciseScreen(p.planId!, p.id!, `/plans/${p.planId}/days/${p.dayId}`))
  .add("/plans/:planId/days/:dayId/groups/:index", (p) => new GroupEditScreen(app, p.planId!, p.dayId!, Number(p.index)))
  .add("/plans/:planId/days/:dayId/groups/:index/exercises/:id", (p) =>
    planExerciseScreen(p.planId!, p.id!, `/plans/${p.planId}/days/${p.dayId}/groups/${p.index}`),
  )
  .add("/exercises", () => new ExercisesScreen(app))
  .add("/exercises/:id", (p) => exerciseScreen(p.id!, "fixed"))
  .add("/exercises/:id/:mode", (p) => exerciseScreen(p.id!, p.mode === "perSet" ? "perSet" : "fixed"))
  .add("/settings", () => new SettingsScreen(app))
  .add("/settings/backup", () => new BackupScreen(app))
  .add("/settings/debug/troubleshooting", () => new TroubleshootingScreen(app));

/** Opened from a plan, the exercise shows the sets for that plan's logging style. */
function planExerciseScreen(planId: string, id: string, backPath: string): ExerciseEditScreen {
  return new ExerciseEditScreen(app, id, backPath, app.store.plan(planId)?.mode ?? "fixed");
}

function exerciseScreen(id: string, mode: PlanMode): ExerciseEditScreen {
  return new ExerciseEditScreen(app, id, "/exercises", mode, (next) => `/exercises/${id}/${next}`);
}

installTouchTooltips();
// iOS Safari only applies :active styles when the page listens to touches.
document.addEventListener("touchstart", () => {}, { passive: true });
// Asks the browser not to evict data under storage pressure; browsers may ignore it.
void navigator.storage?.persist?.();
router.render();
reportUnreadData(app.store);
