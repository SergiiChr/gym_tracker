import { vi } from "vitest";

/** Happy DOM does not draw the finish runner or animate the card fold. */
export function stubWorkoutAnimations(): void {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(new Proxy({} as CanvasRenderingContext2D, {
    get: () => () => undefined,
  }));
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
}
