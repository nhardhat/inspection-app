/**
 * How Bluebeam Revu draws markups (SPEC 5b, engineer 2026-12-03): the app,
 * the PDF pack and the editable PDF all draw with these rules, so a markup
 * looks the same in each, including after Bluebeam redraws it.
 *
 * Read from Bluebeam's own drawings of a calibration sheet
 * (scripts/bluebeam-calibration.ts) and the engineer's Hardhat tool chest;
 * bluebeamGeometry.test.ts checks them against Bluebeam's numbers. Sizes
 * are PDF points and don't scale with the sheet. Points are on the page as
 * shown, y down.
 */
import type { Point } from "../drawings/viewer/viewTransform";

/** A text box's margin (the tool chest's "margin:3pt"). */
export const TEXT_MARGIN = 3;
/** Line spacing, times the text size ("line-height" 1.15). */
export const LINE_HEIGHT = 1.15;
/** The first baseline below the text area's top, times the text size. */
export const FIRST_BASELINE = 0.76229;
/** The pin tool's letter size (the tool chest's 13 pt). */
export const PIN_TEXT_SIZE = 13;
/** The pin tool's border and leader width. */
export const PIN_LINE_WIDTH = 1;
/** Arrowhead arm length per unit of Bluebeam's head size (LES). */
const ARM_PER_SIZE = 9;
/** Each arrowhead arm is 30 degrees off the line. */
const ARM_ANGLE = Math.PI / 6;

/**
 * Bluebeam's arrowhead size (LES) for a line width: the tool chest's 0.5 at
 * 1 pt, growing with the line so thicker arrows keep a visible head.
 */
export function headSize(lineWidth: number): number {
  return 0.5 * Math.max(1, lineWidth);
}

/**
 * An open arrowhead's two arm ends at `tip`, for a line arriving from
 * `from` (Bluebeam draws the line to the tip, then each arm from its end
 * to the tip).
 */
export function arrowArms(
  from: Point,
  tip: Point,
  size: number,
): [Point, Point] {
  const dx = from.x - tip.x;
  const dy = from.y - tip.y;
  const length = Math.hypot(dx, dy) || 1;
  const ux = dx / length;
  const uy = dy / length;
  const arm = ARM_PER_SIZE * size;
  const turn = (a: number) => ({
    x: tip.x + arm * (ux * Math.cos(a) - uy * Math.sin(a)),
    y: tip.y + arm * (ux * Math.sin(a) + uy * Math.cos(a)),
  });
  return [turn(ARM_ANGLE), turn(-ARM_ANGLE)];
}

/** How far text sits inside a text box's edge: border, margin and 1 pt. */
export function textInset(lineWidth: number): number {
  return lineWidth + TEXT_MARGIN + 1;
}

/** A text box's size (border included) for its lines' widths. */
export function textBoxSize(
  lineWidths: number[],
  fontSize: number,
  lineWidth: number,
): { width: number; height: number } {
  const inset = textInset(lineWidth);
  const lines = Math.max(1, lineWidths.length);
  return {
    width: Math.max(0, ...lineWidths) + 2 * inset,
    height: (LINE_HEIGHT * lines - (LINE_HEIGHT - 1)) * fontSize + 2 * inset,
  };
}

/**
 * Where each line of text starts (left end of its baseline) in a text box
 * whose top-left corner (border included) is `box`.
 */
export function textBaselines(
  box: Point,
  lines: number,
  fontSize: number,
  lineWidth: number,
): Point[] {
  const inset = textInset(lineWidth);
  return Array.from({ length: lines }, (_, i) => ({
    x: box.x + inset,
    y: box.y + inset + FIRST_BASELINE * fontSize + i * LINE_HEIGHT * fontSize,
  }));
}

export interface PinLayout {
  centre: Point;
  /** The circle through the letter box's corners. */
  radius: number;
  /** The letter's baseline start. */
  text: Point;
  fontSize: number;
  lineWidth: number;
}

/**
 * A pin as the tool chest's pin draws it: a circle callout, its letter in a
 * text box centred on the pin, the circle through the box's corners.
 */
export function pinLayout(
  centre: Point,
  letterWidth: number,
  fontSize = PIN_TEXT_SIZE,
  lineWidth = PIN_LINE_WIDTH,
): PinLayout {
  const box = textBoxSize([letterWidth], fontSize, lineWidth);
  const corner = { x: centre.x - box.width / 2, y: centre.y - box.height / 2 };
  return {
    centre,
    radius: Math.hypot(box.width, box.height) / 2,
    text: textBaselines(corner, 1, fontSize, lineWidth)[0],
    fontSize,
    lineWidth,
  };
}
