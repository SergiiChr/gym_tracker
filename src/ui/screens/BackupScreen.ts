import { MINIMAL_BACKUP } from "../../model/backupExample";
import { addPresets, emptyData } from "../../model/presets";
import { log } from "../../services/log";
import type { App } from "../App";
import { GoogleDrivePanel } from "../components/googleDrivePanel";
import { confirmDialog } from "../components/popups";
import { deleteButton, page, toast } from "../components/layout";
import { actionRow, group } from "../components/list";
import { downloadFile, h } from "../dom";
import { ICONS } from "../icons";
import type { Screen } from "../Router";

export class BackupScreen implements Screen {
  private drivePanel: GoogleDrivePanel | undefined;

  constructor(private readonly app: App) {}

  render(): HTMLElement {
    const unit = this.app.store.data.settings.unit;
    this.drivePanel = new GoogleDrivePanel(this.app.drive);
    return page(
      "Backup & restore",
      { back: "/settings" },
      group(
        null,
        [
          actionRow("Export data", "Download all data as a JSON file", () => this.exportData(), ICONS.download),
          actionRow("Import data", "Replace all data with a JSON backup", () => this.importData(), ICONS.upload),
        ],
        "Without Google Drive sync, data stays in this browser. Export a backup before clearing browser data "
        + "or switching devices. On iPhone, Safari may delete website data after 7 days without a visit.",
      ),
      this.drivePanel.element,
      group(
        "Data format",
        [
          h(
            "li",
            { className: "row" },
            h(
              "div",
              { className: "row-content format-hint" },
              h(
                "ul",
                {},
                h("li", {}, "A JSON file, like the one Export produces."),
                h("li", {}, "Exercises need an id and a name; plan days list slots of exercise ids in order. A slot with several ids is an exercise group."),
                h("li", {}, `Plan "mode": "fixed" is Same weight, "perSet" is Weight per set.`),
                h("li", {}, `Weights are in ${unit}. A scheme for one mode is copied to the other.`),
                h("li", {}, "Settings, history and other fields are optional and get defaults."),
              ),
              h("pre", { className: "code" }, MINIMAL_BACKUP),
            ),
          ),
          actionRow("Copy example", "Copy the example to the clipboard", () => this.copyExample(), ICONS.copy),
        ],
      ),
      group("Data", [
        actionRow("Add preset plans", "Add the 5×5 A/B and HIT 4-day split plans with their exercises", () => {
          addPresets(this.app.store.data);
          this.app.store.save();
          toast("Presets added");
        }),
      ]),
      deleteButton("Clear all data", "Delete all plans, exercises, history and settings", () =>
        confirmDialog({
          title: "Clear all data?",
          message: "Deletes all plans, exercises, history and settings. This can't be undone. "
            + "If Google Drive is connected, these deletions can sync to Drive.",
          action: "Clear",
          destructive: true,
          onConfirm: () => {
            this.app.store.data = emptyData();
            this.app.commit();
          },
        }),
      ),
    );
  }

  dispose(): void {
    this.drivePanel?.dispose();
  }

  private exportData(): void {
    downloadFile(`gym-tracker-${new Date().toISOString().slice(0, 10)}.json`, this.app.store.exportJson(), "application/json");
  }

  private importData(): void {
    const input = h("input", { type: "file", accept: "application/json,.json" });
    input.addEventListener("change", async () => {
      const file = input.files?.[0];
      if (!file) return;
      const json = await file.text();
      confirmDialog({
        title: "Replace all data?",
        message: "Current plans, exercises, history and settings are replaced with this backup.",
        action: "Replace",
        destructive: true,
        onConfirm: () => {
          try {
            this.app.store.importJson(json);
            this.app.commit();
            toast("Backup imported");
          } catch (error) {
            log.error("Backup import failed", error);
            toast("This file is not a gym tracker backup. Nothing was changed.");
          }
        },
      });
    });
    input.click();
  }

  private copyExample(): void {
    navigator.clipboard.writeText(MINIMAL_BACKUP).then(
      () => toast("Example copied"),
      (error: unknown) => {
        log.warn("Couldn't copy the backup example", error);
        toast("Couldn't copy. Select the example text instead.");
      },
    );
  }
}
