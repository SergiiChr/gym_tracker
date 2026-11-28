import type { SyncConflict } from "../../model/driveMerge";
import { DRIVE_SCOPE } from "../../services/GoogleDrive";
import type { GoogleDriveSync } from "../../services/GoogleDriveSync";
import { actionSheet } from "./popups";
import { group, row } from "./list";
import { h } from "../dom";
import { loadGoogleDriveSignIn } from "../googleDriveSignIn";

export class GoogleDrivePanel {
  readonly element = h("div");
  private signIn: Awaited<ReturnType<typeof loadGoogleDriveSignIn>> | undefined;
  private loading = false;
  private connecting = false;
  private error = "";
  private readonly stopListening: (() => void) | undefined;

  constructor(private readonly drive?: GoogleDriveSync) {
    this.stopListening = drive?.onStatus(() => this.render());
    this.render();
    if (drive) void this.prepareSignIn();
  }

  dispose(): void {
    this.stopListening?.();
  }

  private async prepareSignIn(): Promise<void> {
    this.loading = true;
    this.error = "";
    this.render();
    try {
      this.signIn = await loadGoogleDriveSignIn();
    } catch (error) {
      this.error = error instanceof Error ? error.message : "Google sign-in is unavailable.";
    } finally {
      this.loading = false;
      this.render();
    }
  }

  private async connect(): Promise<void> {
    if (!this.drive || !this.signIn || this.connecting) return;
    this.connecting = true;
    this.error = "";
    this.render();
    try {
      const { token, expiresAt } = await this.signIn(this.drive.clientId, DRIVE_SCOPE);
      await this.drive.connect(token, expiresAt);
    } catch (error) {
      this.error = error instanceof Error ? error.message : "Google sign-in didn't finish.";
    } finally {
      this.connecting = false;
      this.render();
    }
  }

  private render(): void {
    const drive = this.drive;
    if (!drive) {
      this.element.replaceChildren(group("Google Drive", [row({ title: "Google Drive is not set up for this site" })]));
      return;
    }
    const status = drive.status;
    const rows: HTMLLIElement[] = [];
    const connected = status.kind !== "disconnected" && status.kind !== "expired";
    if (this.connecting) rows.push(row({ title: "Connecting to Google Drive…" }));
    else if (!connected) {
      if (this.loading) rows.push(row({ title: "Loading Google sign-in…" }));
      else if (!this.signIn) rows.push(driveButton("Retry Google sign-in", () => void this.prepareSignIn()));
      else rows.push(driveButton(status.kind === "expired" ? "Reconnect Google Drive" : "Connect Google Drive",
        () => void this.connect()));
    }
    if (this.error) rows.push(row({ title: this.error }));
    if (status.kind === "syncing") rows.push(row({ title: "Syncing with Google Drive…" }));
    if (status.kind === "waiting") {
      rows.push(row({ title: "Google Drive has updates", subtitle: "Finish editing to apply them." }));
    }
    if (status.kind === "error") rows.push(row({ title: status.message }));
    if (status.kind === "synced") {
      rows.push(row({ title: "Last synced", subtitle: new Date(status.at).toLocaleString() }));
    }
    if (status.kind === "conflict") {
      const conflict = status.conflicts[0];
      if (conflict) {
        const count = status.conflicts.length;
        rows.push(row({
          title: count === 1 ? "Sync paused for one conflict" : `Sync paused for ${count} conflicts`,
          subtitle: "Choose which changes to keep before syncing.",
        }));
        rows.push(driveButton("Review conflict", () => this.review(drive, status.reviewId, conflict)));
      }
    }
    if (connected) {
      if (status.kind !== "syncing" && status.kind !== "conflict") {
        rows.push(driveButton("Sync now", () => void drive.sync()));
      }
      rows.push(driveButton("Disconnect on this device", () => drive.disconnect()));
    }
    this.element.replaceChildren(group(
      "Google Drive",
      rows,
      "Finished workouts, plans, exercises and settings sync while connected. "
      + "Unfinished workouts stay on this device. Google may ask you to reconnect when you reopen the app.",
    ));
  }

  private review(drive: GoogleDriveSync, reviewId: number, conflict: SyncConflict): void {
    actionSheet(conflict.name, [
      {
        label: "Keep Online",
        subtitle: conflict.online,
        onSelect: () => drive.resolve(reviewId, conflict.key, "Online"),
      },
      {
        label: "Keep Local",
        subtitle: conflict.local,
        onSelect: () => drive.resolve(reviewId, conflict.key, "Local"),
      },
    ], { subtitle: "Which version should Gym Tracker keep?" });
  }
}

function driveButton(label: string, onclick: () => void): HTMLLIElement {
  return h("li", { className: "row row-action" },
    h("button", { className: "row-content clickable drive-action", type: "button", onclick }, label));
}
