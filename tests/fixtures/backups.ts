const plan = {
  id: "p",
  name: "Plan",
  mode: "fixed",
  days: [{ id: "d", name: "Day", exerciseIds: ["squat", "missing"] }],
};

export const version1Backup = {
  version: 1,
  exercises: [{ id: "squat", name: "Squat", sets: [{ reps: 5, weight: 60 }] }],
  plans: [plan],
};

export const version2Backup = {
  version: 2,
  exercises: [],
  plans: [],
  history: [{
    id: "w",
    planId: "p",
    planName: "Plan",
    mode: "fixed",
    dayId: "d",
    dayName: "Day",
    startedAt: 0,
    finishedAt: 1,
    exercises: [{
      exerciseId: "squat",
      name: "Squat",
      bodyweight: false,
      sets: [
        { targetReps: 5, reps: 5, weight: 60 },
        { targetReps: 5, reps: null, weight: 60 },
      ],
    }],
  }],
};

export const version3Backup = { version: 3, exercises: [], plans: [plan] };

export const version4Backup = {
  version: 4,
  exercises: [
    { id: "hack-squat", name: "Hack Squat", schemes: { fixed: [{ reps: 5, weight: 80 }, { reps: 5, weight: 80 }] } },
    { id: "lateral-raise", name: "Lateral Raise", schemes: { fixed: [{ reps: 15, maxReps: 25, weight: 8 }] } },
  ],
  plans: [{
    id: "full-body",
    name: "Full body A/B/C",
    mode: "fixed",
    days: [{ id: "day-a", name: "Day A", slots: [["hack-squat"], ["lateral-raise"]] }],
  }],
};

export const activeWorkoutBackup = {
  version: 5,
  exercises: [{ id: "squat", name: "Squat", schemes: { perSet: [{ reps: 5, weight: 60 }] } }],
  plans: [],
  activeWorkout: {
    id: "w",
    planId: "p",
    planName: "Plan",
    mode: "perSet",
    dayId: "d",
    dayName: "Day",
    startedAt: 1000,
    finishedAt: null,
    exercises: [{
      exerciseId: "squat",
      name: "Squat",
      bodyweight: false,
      sets: [{ targetReps: 5, reps: 5, weight: 60, done: true, planIndex: 0 }],
    }],
  },
};
