import { log } from "../../services/log";
import type { App } from "../App";
import { page } from "../components/layout";
import { actionRow, group } from "../components/list";
import { clearErrorLog, exportErrorLog } from "../errorLog";
import { ICONS } from "../icons";
import type { Screen } from "../Router";

export class TroubleshootingScreen implements Screen {
  constructor(private readonly app: App) {}

  render(): HTMLElement {
    const { store, router } = this.app;
    return page(
      "Troubleshooting",
      { back: "/settings" },
      group(
        null,
        [
          actionRow(
            "Export error log",
            "Download recent errors and warnings as a text file",
            () => exportErrorLog(store),
            ICONS.download,
          ),
          actionRow("Clear error log", "Delete all logged errors and warnings", () => {
            clearErrorLog(store);
            router.render();
          }, ICONS.trash),
        ],
        `${log.size} ${log.size === 1 ? "entry" : "entries"} logged. `
          + (store.unreadCopy() === null ? "" : "The log keeps a copy of unreadable saved data until it is cleared. ")
          + "Attach the file when reporting a problem.",
      ),
    );
  }
}
