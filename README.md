# Gym Tracker

Single page workout tracker.
Runs fully in the browser and saves your data there, with optional Google Drive sync and no app server.

## Features

- Plans with days, drag to reorder, swipe to delete.
- Two logging styles per plan:
  - **Same weight**: one weight per exercise, tap circles to log reps.
  - **Weight per set**: reps and weight for every set (pyramids, top sets).
- Exercises are shared between days and plans, so progress carries over.
  Each exercise keeps separate sets and weights per logging style, so a plan can switch style without duplicating exercises.
- Auto-increment with global rules and per-exercise overrides (step, target reps, last set only).
- Double progression: sets have a rep range (like 3×6–10) and the weight goes up once every set reaches the top.
- Exercise groups: alternatives that act as one exercise in a workout; swap between them with ⟳, only the one done is saved.
- A card with every set done folds away after a 3 second countdown, shown as a stick figure running to a finish line; changing reps knocks him down and restarts it.
- Rest timer, workout history with duration, kg/lbs, JSON backup export/import and optional Google Drive sync.
- Presets: 5×5 A/B, HIT 4-day split and Full body A/B/C.
- Tooltips on hover, or on long press on touch screens.

## Development

Requires Node 22+.

```sh
npm install
npm run dev      # local dev server with hot reload
npm test         # unit tests (vitest)
npm run build    # type-check and build the static site into dist/
npm run build:single  # same, plus one self-contained file in dist-single/
```

## Code layout

- `src/model` – data types, presets, unit conversion.
- `src/services` – storage and workout/progression logic, no DOM access (unit tested).
- `src/ui` – router, reusable components and one class per screen.
- `src/vendor` – dropped-in packages with their own docs, like the `<finish-runner>` web component.
- `tests` – unit tests.

## Hosting

The build uses relative paths, so it runs from any static host.

**GitHub Pages** (default): every push to `main` runs the tests and deploys `dist/` via `.github/workflows/pages.yml`.
One-time setup: repo Settings → Pages → Source: "GitHub Actions".
The site is then at `https://<user>.github.io/gym_tracker/`.

**Single file** (tiiny.host or any host that takes one file): `npm run build:single` writes a self-contained `dist-single/index.html` with scripts, styles and icons inlined.
Pull request CI also builds it: download the `gym-tracker-single-file` artifact from the run page.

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
