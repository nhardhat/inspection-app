import { describe, expect, test } from "vitest";
import type { Markup } from "../../db/types";
import { drawMark, markWidth, shapeDrawing, touchesMark } from "./markGeometry";

const A3 = { width: 1191, height: 842 };

const shape = (
  tool: Markup["tool"],
): Pick<Markup, "tool" | "points" | "weight"> => ({
  tool,
  points: [0.2, 0.2, 0.6, 0.5],
  weight: 0.0025,
});

describe("shapes", () => {
  test("lines and arrows go any direction; shapes close", () => {
    const line = drawMark(shape("line"), A3);
    expect(line.d).toBe("M 238.2 168.4 L 714.6 421");
    expect(line.closed).toBe(false);
    for (const tool of ["rect", "ellipse", "cloud"] as const) {
      const drawing = drawMark(shape(tool), A3);
      expect(drawing.closed).toBe(true);
    }
  });

  test("an arrowhead is open, as Bluebeam's, and grows with the line", () => {
    const thin = shapeDrawing("arrow", { x: 0, y: 0 }, { x: 100, y: 0 }, 1);
    const thick = shapeDrawing("arrow", { x: 0, y: 0 }, { x: 100, y: 0 }, 3);
    // 1 pt: Bluebeam's head size 0.5, arms 4.5 pt at 30 degrees.
    expect(thin.head).toBe("M 96.1 -2.25 L 100 0 L 96.1 2.25");
    expect(thick.head).toBe("M 88.31 -6.75 L 100 0 L 88.31 6.75");
    // The line runs to the tip.
    expect(thick.d).toBe("M 0 0 L 100 0");
  });

  test("a cloud's scallops are Bluebeam's, whatever the weight", () => {
    const a = { x: 0, y: 0 };
    const b = { x: 120, y: 60 };
    // 360 pt round at 14.4 pt a scallop: 25 of them, each 3 cubics or more.
    const thin = shapeDrawing("cloud", a, b, 1);
    expect(thin.d).toBe(shapeDrawing("cloud", a, b, 4).d);
    expect((thin.d.match(/C /g) ?? []).length).toBeGreaterThanOrEqual(75);
    const top = thin.outline.filter((p) => p.x > 1 && p.x < 119 && p.y < 0);
    expect(top.length).toBeGreaterThan(0); // above the box: outwards
  });

  test("the eraser touches a shape's outline, not its middle", () => {
    const reach = 4;
    const edge = { x: 0.2 * A3.width, y: 0.35 * A3.height };
    const centre = { x: 0.4 * A3.width, y: 0.35 * A3.height };
    expect(touchesMark(shape("rect"), A3, edge, reach)).toBe(true);
    expect(touchesMark(shape("rect"), A3, centre, reach)).toBe(false);
    expect(markWidth(0.0025, A3)).toBeCloseTo(2.1, 1);
  });
});
