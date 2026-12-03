import { describe, expect, test } from "vitest";
import { PIN_ARROW, arrowShape } from "./arrows";

const R = 14.8;

describe("pin arrows (Bluebeam's pin leader)", () => {
  test("1 pt, with Bluebeam's open head for that width", () => {
    expect(PIN_ARROW.width).toBe(1);
    expect(PIN_ARROW.headSize).toBe(0.5);
  });

  test("to the side: a dog leg out of the circle's side facing the tip", () => {
    const left = arrowShape({ x: 1000, y: 800 }, { x: 600, y: 400 }, R)!;
    expect(left.line).toEqual([
      { x: 1000 - R, y: 800 },
      { x: 1000 - 5 * R, y: 800 },
      { x: 600, y: 400 },
    ]);
    const right = arrowShape({ x: 1000, y: 800 }, { x: 1400, y: 1200 }, R)!;
    expect(right.line[0]).toEqual({ x: 1000 + R, y: 800 });
    expect(right.line[1]).toEqual({ x: 1000 + 5 * R, y: 800 });
  });

  test("an open head on the tip, arms back along the last leg", () => {
    const shape = arrowShape({ x: 100, y: 100 }, { x: 400, y: 100 }, R)!;
    const [a, tip, b] = shape.head;
    expect(tip).toEqual({ x: 400, y: 100 });
    for (const arm of [a, b]) {
      expect(Math.hypot(arm.x - tip.x, arm.y - tip.y)).toBeCloseTo(4.5);
      expect(arm.x).toBeLessThan(400);
    }
    expect(a.y).toBeCloseTo(200 - b.y);
  });

  test("above or below the pin: straight from the circle's edge", () => {
    const shape = arrowShape({ x: 1000, y: 800 }, { x: 1000, y: 400 }, R)!;
    expect(shape.line).toEqual([
      { x: 1000, y: 800 - R },
      { x: 1000, y: 400 },
    ]);
  });

  test("are left out when the tip is on the pin", () => {
    expect(arrowShape({ x: 100, y: 100 }, { x: 110, y: 100 }, R)).toBeNull();
  });
});
