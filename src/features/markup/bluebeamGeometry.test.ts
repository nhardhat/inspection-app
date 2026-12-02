import { expect, test } from "vitest";
import {
  arrowArms,
  headSize,
  pinLayout,
  textBaselines,
  textBoxSize,
} from "./bluebeamGeometry";

// Bluebeam's own drawings of the calibration sheet (2026-12-03), in PDF
// space (y up); the rules work y down, so y is negated going in and out.
const down = (x: number, y: number) => ({ x, y: -y });
const close = (a: { x: number; y: number }, x: number, y: number) => {
  expect(a.x).toBeCloseTo(x, 2);
  expect(-a.y).toBeCloseTo(y, 2);
};
/** Arial's (Helvetica's) widths per point of size. */
const WIDTH = { A: 0.667, W: 0.944, TEXT: 2.556 };

test("open arrowheads: 30 degree arms, 9 pt per unit of head size, any width", () => {
  // Arrow W 1, 2, 4 and 8 at LES 0.5 all drew these arms.
  const [a, b] = arrowArms(down(901, 1420), down(1021, 1500), 0.5);
  close(a, 1016.507, 1499.709);
  close(b, 1019.003, 1495.965);
  // LES 1.
  const [c, d] = arrowArms(down(1721, 1420), down(1841, 1500), 1);
  close(c, 1832.014, 1499.418);
  close(d, 1837.006, 1491.929);
  expect(headSize(1)).toBe(0.5);
});

test("text boxes: size and baselines as Bluebeam sets them", () => {
  // Text box 12 pt W 1 "TEXT" (the tool chest's), wrapped by the
  // calibration sheet into "TEX" / "T": two lines.
  expect(textBoxSize([12 * WIDTH.TEXT], 12, 1).width).toBeCloseTo(40.672, 2);
  expect(textBoxSize([1, 1], 12, 1).height).toBeCloseTo(35.8, 2);
  expect(textBoxSize([1, 1], 8, 1).height).toBeCloseTo(27.2, 2);
  expect(textBoxSize([1, 1], 20, 1).height).toBeCloseTo(53, 2);
  expect(textBoxSize([1, 1], 12, 4).height).toBeCloseTo(41.8, 2);
  // Baselines from the box's top-left (border included).
  const [first, second] = textBaselines(down(451, 301.8), 2, 12, 1);
  close(first, 456, 287.6526);
  close(second, 456, 273.8526);
  close(textBaselines(down(121, 297.2), 1, 8, 1)[0], 126, 286.1017);
  close(textBaselines(down(1441, 307.8), 1, 12, 4)[0], 1449, 290.6526);
});

test("pins: the circle through the letter box's corners", () => {
  // Pin 13 pt W 1 "A".
  const pin = pinLayout(down(460.3354, 871.475), 13 * WIDTH.A);
  expect(pin.radius).toBeCloseTo(475.1476 - 460.3354, 2);
  close(pin.text, 456, 868.0652);
  // Pin 8 pt "A".
  const small = pinLayout(down(188.668, 868.6), 8 * WIDTH.A, 8);
  expect(small.radius).toBeCloseTo(200.4916 - 188.668, 2);
  close(small.text, 186, 866.5017);
  // Pin 13 pt "W", and W 2.
  expect(pinLayout(down(0, 0), 13 * WIDTH.W).radius).toBeCloseTo(
    1288.142 - 1272.135,
    2,
  );
  expect(pinLayout(down(0, 0), 13 * WIDTH.A, 13, 2).radius).toBeCloseTo(
    1827.555 - 1811.335,
    2,
  );
});
