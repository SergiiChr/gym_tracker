import { MINIMAL_BACKUP } from "../../model/backupExample";
import { log } from "../../services/log";
import type { App } from "../App";
import { confirmDialog } from "../components/popups";
import { page, toast } from "../components/layout";
import { actionRow, group } from "../components/list";
import { downloadFile, h } from "../dom";
import { LOGGING_STYLE_LABELS } from "../format";
import { ICONS } from "../icons";
import type { Screen } from "../Router";

export class BackupScreen implements Screen {
  constructor(private readonly app: App) {}

  render(): HTMLElement {
    return page(
      "Backup & restore",
      { back: "/settings" },
      group(
        null,
        [
          actionRow("Export data", "Download all data as a JSON file", () => this.exportData(), ICONS.download),
          actionRow("Import data", "Replace all data with a JSON backup", () => this.importData(), ICONS.upload),
        ],
        "Data is stored in this browser only. Export a backup before clearing browser data or switching devices. On iPhone, add the app to the Home Screen: Safari may delete website data after 7 days without a visit.",
      ),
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
                h("li", {}, `Plan "mode": "fixed" is ${LOGGING_STYLE_LABELS.fixed}, "perSet" is ${LOGGING_STYLE_LABELS.perSet}.`),
                h("li", {}, "Weights use the unit in the backup, or kg if none is set. Sets for one logging style are copied to the other."),
                h("li", {}, "Settings, history and other fields are optional and get defaults."),
              ),
              h("pre", { className: "code" }, MINIMAL_BACKUP),
            ),
          ),
          actionRow("Copy example", "Copy the example to the clipboard", () => this.copyExample(), ICONS.copy),
        ],
      ),
    );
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
            this.app.router.render();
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
