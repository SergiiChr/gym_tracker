import { DATA_VERSION } from "./presets";

/** A backup with one exercise and one plan day, shown on the Backup & restore screen. */
export const MINIMAL_BACKUP = `{
  "version": ${DATA_VERSION},
  "exercises": [{
    "id": "squat",
    "name": "Squat",
    "schemes": {
      "fixed": [
        { "reps": 5, "weight": 60 }
      ]
    }
  }],
  "plans": [{
    "id": "plan1",
    "name": "My plan",
    "mode": "fixed",
    "days": [{
      "id": "dayA",
      "name": "Day A",
      "slots": [["squat"]]
    }]
  }]
}`;
