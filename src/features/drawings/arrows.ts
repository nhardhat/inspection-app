/**
 * Arrows from a pin to the spots it refers to (SPEC sections 5 and 5b).
 * Pure geometry in page units (PDF points), shared by the viewer, the pinch
 * snapshot and the PDF export, so all draw them the same. Drawn as
 * Bluebeam draws the pin tool's leader (SPEC 5b): 1 pt, from the circle's
 * edge, with an open arrowhead.
 */
import {
  PIN_LINE_WIDTH,
  arrowArms,
  headSize,
} from "../markup/bluebeamGeometry";
import type { Point } from "./viewer/viewTransform";

/** A pin arrow's line width and arrowhead size (Bluebeam's LES). */
export const PIN_ARROW = {
  width: PIN_LINE_WIDTH,
  headSize: headSize(PIN_LINE_WIDTH),
};

export interface ArrowShape {
  /** From the circle's edge, through the dog leg's elbow, to the tip. */
  line: Point[];
  /** The open head: an arm's end, the tip, the other arm's end. */
  head: [Point, Point, Point];
}

/**
 * A dog leg's elbow from the pin's centre: two pin widths of shoulder
 * beside the pin (engineer, 2026-10-06), in pin radii.
 */
const ELBOW = 5;

/**
 * The line and head for an arrow from `from` (the pin's centre, the pin
 * `radius` round) to `to` (the tip), both in page units: a dog leg,
 * drafting style (engineer, 2026-10-06), a horizontal shoulder out of the
 * pin's side facing the tip, then straight to it. A tip above or below the
 * pin (within the shoulder) gets a straight line from the circle's edge.
 * Null when the tip is on the pin.
 */
export function arrowShape(
  from: Point,
  to: Point,
  radius: number,
): ArrowShape | null {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const distance = Math.hypot(dx, dy);
  if (distance <= radius * 1.5) return null;
  const elbow = radius * ELBOW;
  const line =
    Math.abs(dx) > elbow
      ? [
          { x: from.x + Math.sign(dx) * radius, y: from.y },
          { x: from.x + Math.sign(dx) * elbow, y: from.y },
          to,
        ]
      : [
          {
            x: from.x + (dx / distance) * radius,
            y: from.y + (dy / distance) * radius,
          },
          to,
        ];
  const [a, b] = arrowArms(line[line.length - 2], to, PIN_ARROW.headSize);
  return { line, head: [a, to, b] };
}
