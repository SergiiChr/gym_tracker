const DRIVE_API = "https://www.googleapis.com/drive/v3/files";
const DRIVE_UPLOAD = "https://www.googleapis.com/upload/drive/v3/files";
const APP_DATA_FOLDER = "appDataFolder";
const BACKUP_NAME = "gym-tracker-backup.json";
const BACKUP_PROPERTY = "gymTrackerBackup";
const BACKUP_FIELDS = "id,description,createdTime";
const JSON_TYPE = "application/json";
export const DRIVE_REQUEST_TIMEOUT_MS = 30_000;

export const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.appdata";

export interface DriveBackup {
  id: string;
  createdAt: number;
  parents: string[];
  roots: string[];
}

export class DriveRequestError extends Error {
  constructor(readonly status: number) {
    super(`Google Drive returned HTTP ${status}.`);
  }
}

export class GoogleDrive {
  constructor(
    private readonly token: string,
    private readonly signal: AbortSignal,
  ) {}

  async listBackups(): Promise<DriveBackup[]> {
    const query = new URLSearchParams({
      spaces: APP_DATA_FOLDER,
      q: `trashed = false and appProperties has { key='${BACKUP_PROPERTY}' and value='1' }`,
      fields: `files(${BACKUP_FIELDS}),nextPageToken,incompleteSearch`,
    });
    const backups = new Map<string, DriveBackup>();
    while (true) {
      const response = await this.request(`${DRIVE_API}?${query}`);
      const page = await response.json() as { files?: unknown[]; nextPageToken?: string; incompleteSearch?: boolean };
      if (page.incompleteSearch) throw new Error("Google Drive returned an incomplete list of backups.");
      for (const file of page.files ?? []) {
        const backup = readBackupInfo(file);
        backups.set(backup.id, backup);
      }
      if (!page.nextPageToken) return [...backups.values()];
      query.set("pageToken", page.nextPageToken);
    }
  }

  async downloadBackup(backup: DriveBackup): Promise<string> {
    const response = await this.request(`${DRIVE_API}/${encodeURIComponent(backup.id)}?alt=media`);
    return response.text();
  }

  async createBackup(json: string, parents: DriveBackup[]): Promise<DriveBackup> {
    const boundary = `gym-tracker-${crypto.randomUUID()}`;
    const metadata = {
      name: BACKUP_NAME,
      appProperties: { [BACKUP_PROPERTY]: "1" },
      parents: [APP_DATA_FOLDER],
      description: JSON.stringify({
        parents: parents.map(({ id }) => id),
        roots: [...new Set(parents.flatMap(({ roots }) => roots))].sort(),
      }),
    };
    const response = await this.request(`${DRIVE_UPLOAD}?uploadType=multipart&fields=${BACKUP_FIELDS}`, {
      method: "POST",
      headers: { "Content-Type": `multipart/related; boundary=${boundary}` },
      body: [
        `--${boundary}\r\nContent-Type: ${JSON_TYPE}; charset=utf-8\r\n\r\n${JSON.stringify(metadata)}\r\n`,
        `--${boundary}\r\nContent-Type: ${JSON_TYPE}\r\n\r\n${json}\r\n`,
        `--${boundary}--\r\n`,
      ].join(""),
    });
    return readBackupInfo(await response.json());
  }

  async deleteBackup(backup: DriveBackup): Promise<void> {
    try {
      await this.request(`${DRIVE_API}/${encodeURIComponent(backup.id)}`, { method: "DELETE" });
    } catch (error) {
      if (!(error instanceof DriveRequestError) || error.status !== 404) throw error;
    }
  }

  private async request(url: string, options?: RequestInit): Promise<Response> {
    const headers = new Headers(options?.headers);
    headers.set("Authorization", `Bearer ${this.token}`);
    const request = new AbortController();
    const cancel = (): void => request.abort();
    this.signal.addEventListener("abort", cancel, { once: true });
    if (this.signal.aborted) cancel();
    const timeout = setTimeout(cancel, DRIVE_REQUEST_TIMEOUT_MS);
    try {
      const response = await fetch(url, { cache: "no-store", ...options, headers, signal: request.signal });
      if (!response.ok) throw new DriveRequestError(response.status);
      return response;
    } finally {
      clearTimeout(timeout);
      this.signal.removeEventListener("abort", cancel);
    }
  }
}

function readBackupInfo(value: unknown): DriveBackup {
  const file = value as { id?: unknown; description?: unknown; createdTime?: unknown } | null;
  if (typeof file?.id !== "string" || typeof file.createdTime !== "string") {
    throw new Error("Google Drive didn't return backup details.");
  }
  const createdAt = Date.parse(file.createdTime);
  if (!Number.isFinite(createdAt)) throw new Error("Google Drive didn't return a valid backup date.");
  if (file.description === undefined || file.description === "") {
    return { id: file.id, createdAt, parents: [], roots: [file.id] };
  }
  if (typeof file.description === "string") {
    const info = JSON.parse(file.description) as Pick<DriveBackup, "parents" | "roots">;
    if (stringIds(info?.parents) && stringIds(info?.roots)) {
      return { id: file.id, createdAt, parents: info.parents, roots: info.roots.length ? info.roots : [file.id] };
    }
  }
  throw new Error("Google Drive didn't return backup details.");
}

export function stringIds(ids: unknown): ids is string[] {
  return Array.isArray(ids) && ids.every((id) => typeof id === "string" && id.length > 0);
}
