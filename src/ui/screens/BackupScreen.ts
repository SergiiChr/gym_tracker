import { MINIMAL_BACKUP } from "../../model/backupExample";
import { addPresets, defaultSettings, emptyData } from "../../model/presets";
import { log } from "../../services/log";
import type { App } from "../App";
import { GoogleDrivePanel } from "../components/GoogleDrivePanel";
import { confirmDialog } from "../components/popups";
import { deleteButton, page, toast } from "../components/layout";
import { actionRow, group } from "../components/list";
import { downloadFile, h } from "../dom";
import { LOGGING_STYLE_LABELS } from "../format";
import { ICONS } from "../icons";
import type { Screen } from "../Router";

export class BackupScreen implements Screen {
  readonly acceptsSyncedData = true;
  private drivePanel: GoogleDrivePanel | undefined;

  constructor(private readonly app: App) {}

  render(): HTMLElement {
    const defaultUnit = defaultSettings().unit;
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
                h("li", {}, "Plan days list slots of exercise IDs in order. A slot with several IDs is an exercise group."),
                h("li", {}, `Plan "mode": "fixed" is ${LOGGING_STYLE_LABELS.fixed}, "perSet" is ${LOGGING_STYLE_LABELS.perSet}.`),
                h("li", {}, `Weights use the unit in the backup, or ${defaultUnit} if none is set.`),
                h("li", {}, "Sets for one logging style are copied to the other if its sets are omitted."),
                h("li", {}, "Settings, history, and the active workout can be omitted."),
              ),
              h("pre", { className: "code" }, MINIMAL_BACKUP),
            ),
          ),
          actionRow("Copy example", "Copy the example to the clipboard", () => this.copyExample(), ICONS.copy),
        ],
      ),
      group("Data", [
        actionRow("Add preset plans", "Add the built-in plans and their exercises", () => {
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
      let json: string;
      try {
        json = await file.text();
      } catch (error) {
        log.error("Couldn't read backup file", error);
        toast("Couldn't read the backup file. Nothing was changed.");
        return;
      }
      confirmDialog({
        title: "Replace all data?",
        message: "Current plans, exercises, history and settings are replaced with this backup.",
        action: "Replace",
        destructive: true,
        onConfirm: () => {
          try {
            this.app.store.importJson(json);
          } catch (error) {
            log.error("Backup import failed", error);
            toast("This file is not a gym tracker backup. Nothing was changed.");
            return;
          }
          this.app.router.render();
          toast("Backup imported");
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
