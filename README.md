# Gym Tracker

Single page workout tracker.
The app runs fully in the browser and keeps its data in `localStorage`.
Google Drive sync is optional and does not require an app server.

## Features

- Plans with days, drag to reorder, swipe to delete.
- Each plan uses one of two logging styles.
  - **Same weight** uses one weight per exercise. Tap circles to log reps.
  - **Weight per set** lets you enter reps and weight for every set, including pyramids and top sets.
- Exercises are shared between days and plans, so progress carries over.
  Each exercise tracks both logging styles separately, so switching styles does not duplicate exercises.
- Auto-increment with global rules and per-exercise overrides (step, target reps, last set only).
- Double progression: sets have a rep range (like 3×6–10) and the weight goes up once every set reaches the top.
- An exercise group offers alternatives for one workout slot. Swap with ⟳. Only the exercise you do is saved.
- When every set is done, a runner counts down to folding the card. Changing reps restarts the countdown.
- Rest timer, workout history with duration, kg/lbs, manual JSON backups, and optional Google Drive sync.
- Preset plans include My preset, 5×5 A/B, HIT 4-day split, and Full body A/B/C.
- Tooltips on hover, or on long press on touch screens.

## Development

Requires Node 22+.

```sh
npm install
npm run dev      # local dev server with hot reload
npm test         # unit tests and rendered screen tests
npm run build    # type-check and build the static site into dist/
npm run build:single  # same, plus one self-contained file in dist-single/
```

## Code layout

- `src/model` – data types, backup parsing and migration, presets, and weight conversion.
- `src/services` – storage and workout/progression logic, no DOM access (unit tested).
- `src/ui` – router, reusable components and one class per screen.
- `src/vendor` – dropped-in packages with their own docs, like the `<finish-runner>` web component.
- `tests` – model, service and screen tests. Shared data and test steps live in `fixtures` and `steps`.

## Hosting

The build uses relative paths, so it runs from any static host.

**GitHub Pages** (default): every push to `main` runs the tests and deploys `dist/` via `.github/workflows/pages.yml`.
One-time setup: repo Settings → Pages → Source: "GitHub Actions".
The site is then at `https://<user>.github.io/gym_tracker/`.

**Single file**. Run `npm run build:single` to write `dist-single/index.html` with scripts, styles and icons inlined.
The pull request checks also attach it as the `gym-tracker-single-file` artifact.

On a phone, open the site and use "Add to Home Screen" for a full screen app look.
On iPhone this also keeps the data safe: Safari deletes storage of websites not visited for 7 days, but not of Home Screen apps.
The Home Screen app and the Safari tab keep separate data.

Use Settings → Backup & restore to export or import a JSON backup or connect Google Drive.

## Google Drive sync

Gym Tracker reads the latest Google Drive backup before uploading changes.
Overlapping uploads are kept separately until they can be combined.
Finished workouts from both devices are kept, and unfinished workouts stay on the device where they started.
If both devices change the same plan or exercise, Backup & restore shows the Online and Local versions.
On first connection, a device with existing data combines finished workouts.
If the libraries differ, Gym Tracker asks which plan library and settings to keep.
The backup is private to Gym Tracker and does not appear in My Drive.
Sync runs while the app is open and connected.
Google can require you to reconnect after reopening the page or when access expires.

To enable Google Drive sync for your deployment:

1. In your Google Cloud project, [enable Google Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com).
2. Configure the Google OAuth consent screen and add your Google account as a test user if the app is in testing mode.
3. [Create a web application client ID](https://developers.google.com/identity/oauth2/web/guides/get-google-api-clientid).
   Add your website's origin, without the path, as an authorized JavaScript origin.
   For the local Vite server, add `http://localhost:5173`.
4. Set `VITE_GOOGLE_DRIVE_CLIENT_ID` to the public client ID in the GitHub repository's Actions variables,
   or set it in your environment before running the build or local dev server.
   The app uses no client secret and requests only the `drive.appdata` scope.
