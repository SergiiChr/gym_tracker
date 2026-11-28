import { expect, it } from "vitest";
import { moveItem } from "../src/ui/components/gestures";

it("moves the selected item while keeping the other items in order", () => {
  const items = ["a", "b", "c"];
  moveItem(items, 0, 2);
  expect(items).toEqual(["b", "c", "a"]);
});
