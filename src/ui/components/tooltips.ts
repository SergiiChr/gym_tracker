import { HOLD_MS } from "./gestures";
import { toast } from "./layout";

/**
 * Desktop gets tooltips from the native `title` attribute on hover.
 * Holding an element with a title shows its tooltip on touch screens.
 * Elements with `data-hold` have their own action and are skipped.
 */
export function installTouchTooltips(): void {
  let timer: number | undefined;
  let shown = false;
  let startX = 0;
  let startY = 0;
  const cancel = (): void => window.clearTimeout(timer);

  document.addEventListener("pointerdown", (e) => {
    shown = false;
    if (e.pointerType === "mouse" || (e.target as Element).closest("[data-hold]")) return;
    const tip = (e.target as Element).closest<HTMLElement>("[title]")?.title;
    if (!tip) return;
    startX = e.clientX;
    startY = e.clientY;
    timer = window.setTimeout(() => {
      shown = true;
      toast(tip);
    }, HOLD_MS);
  });
  // Finger jitter fires pointermove constantly, so only a real drag cancels the hold.
  document.addEventListener("pointermove", (e) => Math.hypot(e.clientX - startX, e.clientY - startY) > 10 && cancel(), { passive: true });
  for (const type of ["pointerup", "pointercancel", "scroll"]) {
    // Capture, because scroll on #app doesn't bubble to the document.
    document.addEventListener(type, cancel, { passive: true, capture: true });
  }
  // Releasing a long press would otherwise also count as a tap.
  document.addEventListener(
    "click",
    (e) => {
      if (!shown) return;
      shown = false;
      e.preventDefault();
      e.stopImmediatePropagation();
    },
    true,
  );
}
