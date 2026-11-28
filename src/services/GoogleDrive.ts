const DRIVE_API = "https://www.googleapis.com/drive/v3/files";
const DRIVE_UPLOAD = "https://www.googleapis.com/upload/drive/v3/files";
const APP_DATA_FOLDER = "appDataFolder";
const BACKUP_NAME = "gym-tracker-backup.json";
const BACKUP_PROPERTY = "gymTrackerBackup";
const BACKUP_FIELDS = "id,headRevisionId";
const JSON_TYPE = "application/json";

export const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.appdata";

export interface DriveBackup {
  id: string;
  headRevisionId: string;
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

  async findBackup(): Promise<DriveBackup | null> {
    const query = new URLSearchParams({
      spaces: APP_DATA_FOLDER,
      q: `trashed = false and appProperties has { key='${BACKUP_PROPERTY}' and value='1' }`,
      orderBy: "modifiedTime desc",
      fields: `files(${BACKUP_FIELDS}),nextPageToken`,
    });
    while (true) {
      const response = await this.request(`${DRIVE_API}?${query}`);
      const page = await response.json() as { files?: unknown[]; nextPageToken?: string };
      if (page.files?.length) return readBackupInfo(page.files[0]);
      if (!page.nextPageToken) return null;
      query.set("pageToken", page.nextPageToken);
    }
  }

  async downloadBackup(backup: DriveBackup): Promise<string> {
    const response = await this.request(`${DRIVE_API}/${encodeURIComponent(backup.id)}?alt=media`);
    return response.text();
  }

  async createBackup(json: string): Promise<DriveBackup> {
    const boundary = `gym-tracker-${crypto.randomUUID()}`;
    const metadata = {
      name: BACKUP_NAME,
      appProperties: { [BACKUP_PROPERTY]: "1" },
      parents: [APP_DATA_FOLDER],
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

  async updateBackup(backup: DriveBackup, json: string): Promise<DriveBackup> {
    const url = `${DRIVE_UPLOAD}/${encodeURIComponent(backup.id)}?uploadType=media&fields=${BACKUP_FIELDS}`;
    const response = await this.request(url, {
      method: "PATCH",
      headers: { "Content-Type": JSON_TYPE },
      body: json,
    });
    return readBackupInfo(await response.json());
  }

  private async request(url: string, options?: RequestInit): Promise<Response> {
    const headers = new Headers(options?.headers);
    headers.set("Authorization", `Bearer ${this.token}`);
    const signal = AbortSignal.any([this.signal, AbortSignal.timeout(30_000)]);
    const response = await fetch(url, { cache: "no-store", ...options, headers, signal });
    if (!response.ok) throw new DriveRequestError(response.status);
    return response;
  }
}

function readBackupInfo(value: unknown): DriveBackup {
  if (value && typeof value === "object" && "id" in value && typeof value.id === "string"
    && "headRevisionId" in value && typeof value.headRevisionId === "string") {
    return { id: value.id, headRevisionId: value.headRevisionId };
  }
  throw new Error("Google Drive didn't return backup details.");
}
