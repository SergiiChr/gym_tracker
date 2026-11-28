import { h } from "../dom";

/** Shows the countdown after a set. Tapping jumps to the next set and dismisses the bar once rest is over. */
export class RestTimer {
  readonly element = h("button", {
    type: "button",
    className: "rest-timer",
    hidden: true,
    title: "Rest timer. Tap to go to the next set",
  });
  private endsAt = 0;
  private interval: number | undefined;

  constructor(onTap: () => void) {
    this.element.addEventListener("click", () => {
      if (this.element.classList.contains("done")) this.stop();
      onTap();
    });
  }

  start(seconds: number): void {
    if (seconds <= 0) return this.stop();
    this.endsAt = Date.now() + seconds * 1000;
    this.element.hidden = false;
    this.element.classList.remove("done");
    window.clearInterval(this.interval);
    this.interval = window.setInterval(() => this.tick(), 250);
    this.tick();
  }

  stop(): void {
    window.clearInterval(this.interval);
    this.element.hidden = true;
  }

  private tick(): void {
    const left = Math.ceil((this.endsAt - Date.now()) / 1000);
    if (left > 0) {
      this.element.textContent = `Rest ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
      return;
    }
    window.clearInterval(this.interval);
    this.element.textContent = "Rest over. Next set!";
    this.element.classList.add("done");
    navigator.vibrate?.([200, 100, 200]);
  }
}
