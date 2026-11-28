// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, it, vi } from "vitest";
import { stubWorkoutAnimations } from "./steps/browser";
import { WorkoutScreenSteps } from "./steps/workoutScreen";

describe("workout screen", () => {
  let workout: WorkoutScreenSteps;

  beforeEach(() => {
    vi.useFakeTimers();
    stubWorkoutAnimations();
    workout = new WorkoutScreenSteps();
  });

  afterEach(() => {
    workout.dispose();
    document.body.replaceChildren();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("clears an earlier rest timer when the next exercise has no rest", () => {
    workout.tapSet("Squat", 1);
    workout.expectRestTimer("Rest 0:30");

    workout.tapSet("Bench", 1);
    workout.expectNoRestTimer();
  });

  it("takes the user to the next set in the exercise already in progress without stopping the timer", () => {
    workout.tapSet("Squat", 1);
    workout.expectRestTimer("Rest 0:30");

    workout.tapRestTimer("Squat", 2);
    vi.advanceTimersByTime(1000);
    workout.expectRestTimer("Rest 0:29");
    vi.advanceTimersByTime(29000);
    workout.expectRestTimer("Rest over. Next set!");
    workout.tapRestTimer("Squat", 2);
    workout.expectNoRestTimer();
  });

  it("saves the order shown after dragging the same exercise twice", () => {
    workout.dragExerciseDown("Bench", "pointerup", ["Squat", "Bench", "Press"]);
    workout.keepOrderForThisWorkout();
    workout.dragExerciseDown("Bench", "pointercancel", ["Squat", "Press", "Bench"]);
    workout.keepOrderForThisWorkout();

    workout.reopenWorkout(["Squat", "Press", "Bench"]);
  });
});
