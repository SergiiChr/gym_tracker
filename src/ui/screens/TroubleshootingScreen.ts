import { log } from "../../services/log";
import { page } from "../components/layout";
import { actionRow, group } from "../components/list";
import { downloadFile } from "../dom";
import { ICONS } from "../icons";
import type { Router, Screen } from "../Router";

export class TroubleshootingScreen implements Screen {
  constructor(private readonly router: Router) {}

  render(): HTMLElement {
    return page(
      "Troubleshooting",
      { back: "/settings" },
      group(
        null,
        [
          actionRow(
            "Export error log",
            "Download recent errors and warnings as a text file",
            exportLog,
            ICONS.download,
          ),
          actionRow("Clear error log", "Delete all logged errors and warnings", () => {
            log.clear();
            this.router.render();
          }, ICONS.trash),
        ],
        `${log.size} ${log.size === 1 ? "entry" : "entries"} logged. Attach the file when reporting a problem.`,
      ),
    );
  }
}

function exportLog(): void {
  const now = new Date().toISOString();
  const header = `Gym tracker error log, exported ${now}\n${navigator.userAgent}\n\n`;
  downloadFile(`gym-tracker-log-${now.slice(0, 10)}.txt`, header + (log.text() || "No errors logged."), "text/plain");
}
