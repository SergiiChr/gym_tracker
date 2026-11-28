import type { Store } from "../services/Store";
import type { GoogleDriveSync } from "../services/GoogleDriveSync";
import type { Router } from "./Router";

/** Shared context handed to every screen. */
export class App {
  constructor(
    readonly store: Store,
    readonly router: Router,
    readonly drive?: GoogleDriveSync,
  ) {}

  /** Persists changes and redraws the current screen. */
  commit(): void {
    this.store.save();
    this.router.render();
  }
}
