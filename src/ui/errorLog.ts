import { log } from "../services/log";
import type { Store } from "../services/Store";
import { confirmDialog } from "./components/popups";
import { downloadFile } from "./dom";

/** Downloads the error log as a text file, followed by the kept copy of saved data that couldn't be read. */
export function exportErrorLog(store: Store): void {
  const now = new Date().toISOString();
  const header = `Gym tracker error log, exported ${now}\n${navigator.userAgent}\n\n`;
  const copy = store.unreadCopy();
  const unread = copy === null ? "" : `\n\nSaved data that couldn't be read:\n${copy}`;
  downloadFile(`gym-tracker-log-${now.slice(0, 10)}.txt`, header + (log.text() || "No errors logged.") + unread, "text/plain");
}

/** Clears the error log and the kept copy of saved data that couldn't be read. */
export function clearErrorLog(store: Store): void {
  log.clear();
  store.clearUnreadCopy();
}

/** Tells the user when the app opened with saved data it couldn't read in full. */
export function reportUnreadData(store: Store): void {
  if (store.unread === null) return;
  const outcome = store.unread === "part" ? "Everything else was loaded." : "The app started with the preset plans.";
  confirmDialog({
    title: "Some saved data couldn't be read",
    message: `${outcome} The error log in Settings lists the details and keeps a copy of the saved data.`,
    action: "Export error log",
    cancel: "OK",
    onConfirm: () => exportErrorLog(store),
  });
}
