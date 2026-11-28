const GOOGLE_IDENTITY_SCRIPT = "https://accounts.google.com/gsi/client";

export interface GoogleDriveAccess {
  token: string;
  expiresAt: number;
}

interface TokenResponse {
  access_token?: string;
  expires_in?: number;
  scope?: string;
  error?: string;
}

interface GoogleOAuth {
  initTokenClient(config: {
    client_id: string;
    scope: string;
    include_granted_scopes: boolean;
    callback: (response: TokenResponse) => void;
    error_callback: (error: { type: string }) => void;
  }): { requestAccessToken(config: { prompt: string }): void };
}

type GoogleDriveSignIn = (clientId: string, scope: string) => Promise<GoogleDriveAccess>;
let signIn: Promise<GoogleDriveSignIn> | undefined;

export function loadGoogleDriveSignIn(): Promise<GoogleDriveSignIn> {
  const loaded = googleOAuth();
  if (loaded) return Promise.resolve((clientId, scope) => requestAccess(loaded, clientId, scope));
  signIn ??= new Promise<GoogleDriveSignIn>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = GOOGLE_IDENTITY_SCRIPT;
    script.async = true;
    script.addEventListener("load", () => {
      const oauth = googleOAuth();
      if (oauth) resolve((clientId, scope) => requestAccess(oauth, clientId, scope));
      else {
        script.remove();
        reject(new Error("Google sign-in is unavailable."));
      }
    });
    script.addEventListener("error", () => {
      script.remove();
      reject(new Error("Couldn't load Google sign-in."));
    });
    document.head.append(script);
  }).catch((error: unknown) => {
    signIn = undefined;
    throw error;
  });
  return signIn;
}

function googleOAuth(): GoogleOAuth | undefined {
  return (window as Window & { google?: { accounts?: { oauth2?: GoogleOAuth } } }).google?.accounts?.oauth2;
}

function requestAccess(oauth: GoogleOAuth, clientId: string, scope: string): Promise<GoogleDriveAccess> {
  return new Promise((resolve, reject) => {
    const client = oauth.initTokenClient({
      client_id: clientId,
      scope,
      include_granted_scopes: false,
      callback: (response) => {
        if (response.error || !response.access_token || !response.scope?.split(/\s+/).includes(scope)) {
          reject(new Error("Google Drive access wasn't granted."));
          return;
        }
        const lifetime = Number(response.expires_in);
        if (!Number.isFinite(lifetime) || lifetime <= 0) {
          reject(new Error("Google sign-in didn't say when access expires."));
          return;
        }
        resolve({ token: response.access_token, expiresAt: Date.now() + lifetime * 1000 });
      },
      error_callback: ({ type }) => reject(new Error(
        type === "popup_failed_to_open" ? "Allow popups to connect Google Drive." : "Google sign-in didn't finish.",
      )),
    });
    client.requestAccessToken({ prompt: "select_account" });
  });
}
