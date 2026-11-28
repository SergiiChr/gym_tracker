import { expect, vi } from "vitest";
import { MemoryStorage, Store } from "../../src/services/Store";
import { reportUnreadData } from "../../src/ui/errorLog";

const TITLE = "Some saved data couldn't be read";

/** Opening the app over saved data, and the dialog it shows when it can't read all of it. */
export class UnreadDataSteps {
  private readonly downloads: Blob[] = [];

  constructor() {
    vi.spyOn(URL, "createObjectURL").mockImplementation((file) => {
      this.downloads.push(file as Blob);
      return "blob:download";
    });
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  }

  openAppWithSavedData(saved: string): void {
    const storage = new MemoryStorage();
    storage.setItem("gym-tracker", saved);
    reportUnreadData(new Store(storage));
  }

  expectNotice(message: string): void {
    const dialog = this.notice();
    expect(dialog.querySelector("p")?.textContent, "the message under the title").toBe(message);
  }

  expectNoNotice(): void {
    expect(document.querySelector("dialog[open]"), "a dialog was open").toBeNull();
  }

  /** Taps Export error log and returns the text of the downloaded file. */
  async exportErrorLog(): Promise<string> {
    this.tap("Export error log");
    expect(this.downloads, "files downloaded").toHaveLength(1);
    return this.downloads[0]!.text();
  }

  private tap(label: string): void {
    const button = [...this.notice().querySelectorAll("button")].find((candidate) => candidate.textContent === label);
    if (!button) throw new Error(`Can't find the ${label} button`);
    button.click();
    expect(document.querySelector("dialog[open]"), "the dialog was still open").toBeNull();
  }

  private notice(): HTMLDialogElement {
    const dialogs = [...document.querySelectorAll<HTMLDialogElement>("dialog[open]")];
    expect(dialogs.map((dialog) => dialog.querySelector("h2")?.textContent), "open dialogs").toEqual([TITLE]);
    return dialogs[0]!;
  }
}
