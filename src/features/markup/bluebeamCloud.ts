/**
 * A revision cloud as Bluebeam Revu draws one (a Polygon annotation with
 * IT PolygonCloud and BE << /S /C /I n >>), so the app, the PDF pack and
 * Bluebeam show the same scallops (SPEC 5b, engineer 2026-12-03). Read from
 * Bluebeam's own drawings of the calibration sheet's clouds and the Hardhat
 * tool chest's; bluebeamCloud.test.ts checks it against them.
 *
 * 1. Pitch: N = round(perimeter / (7.2 * I)) scallops, pitch s = P / N.
 * 2. N circles of radius 0.6 s, centred on the outline at 0, s, 2s ...
 *    along it from vertex 0, walking clockwise as seen on the page.
 * 3. Cusp k: where circles k and k + 1 cross, outside the outline.
 * 4. Path: from cusp 0, each circle (1 ... N - 1, then 0) is drawn
 *    clockwise past its next cusp by 0.37 rad, as 90 degree cubics and a
 *    remainder, then one cubic curls back to the cusp. Open: it ends on
 *    cusp 0 without closing.
 * 5. A piece sweeping t has handles r * 0.5523 * tan(t / 2) long.
 * The scallops don't depend on the line width.
 */
import type { Point } from "../drawings/viewer/viewTransform";

/** The tool chest's cloud intensity (BE I). */
export const CLOUD_INTENSITY = 2;
/** Scallop pitch per unit of intensity, in points (0.1 inch). */
const PITCH = 7.2;
const RADIUS = 0.6;
const K = (4 / 3) * (Math.SQRT2 - 1);
const OVERSHOOT = 0.37;
const QUARTER = Math.PI / 2;
const TAU = Math.PI * 2;

/** One path piece in y-up coordinates: a move, or a cubic's three points. */
type Piece = { move: Point } | { curve: [Point, Point, Point] };

/** The cloud's path in y-up coordinates (PDF space), vertices y up too. */
function cloudPieces(vertices: Point[], intensity: number): Piece[] {
  const n = vertices.length;
  if (n < 2) return [];
  let area = 0;
  for (let i = 0; i < n; i++) {
    const a = vertices[i];
    const b = vertices[(i + 1) % n];
    area += a.x * b.y - b.x * a.y;
  }
  // Walk clockwise from vertex 0 (counter-clockwise input backwards).
  const path =
    area > 0 ? [vertices[0], ...vertices.slice(1).reverse()] : [...vertices];
  path.push(path[0]);
  const lengths = path
    .slice(0, -1)
    .map((p, i) => Math.hypot(path[i + 1].x - p.x, path[i + 1].y - p.y));
  const perimeter = lengths.reduce((a, b) => a + b, 0);
  if (perimeter <= 0) return [];
  const count = Math.max(1, Math.round(perimeter / (PITCH * intensity)));
  const s = perimeter / count;
  const r = RADIUS * s;
  const centres: Point[] = [];
  let seg = 0;
  let segStart = 0;
  for (let k = 0; k < count; k++) {
    const d = k * s;
    while (seg < n - 1 && d > segStart + lengths[seg]) {
      segStart += lengths[seg];
      seg++;
    }
    const t = lengths[seg] > 0 ? (d - segStart) / lengths[seg] : 0;
    const a = path[seg];
    const b = path[seg + 1];
    centres.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  }
  // Where two neighbouring circles cross, left of the walk (outside).
  const cusp = (a: Point, b: Point): Point => {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const d = Math.hypot(dx, dy);
    const h = Math.sqrt(Math.max(0, r * r - (d * d) / 4));
    const ux = d > 0 ? dx / d : 1;
    const uy = d > 0 ? dy / d : 0;
    return { x: (a.x + b.x) / 2 - uy * h, y: (a.y + b.y) / 2 + ux * h };
  };
  const cusps = centres.map((c, k) => cusp(c, centres[(k + 1) % count]));

  const pieces: Piece[] = [{ move: cusps[0] }];
  const on = (c: Point, a: number) => ({
    x: c.x + r * Math.cos(a),
    y: c.y + r * Math.sin(a),
  });
  // One cubic along circle c from angle a0, sweeping t (negative: clockwise).
  const arc = (c: Point, a0: number, t: number) => {
    const a1 = a0 + t;
    const p0 = on(c, a0);
    const p3 = on(c, a1);
    const h = r * K * Math.tan(Math.abs(t) / 2) * Math.sign(t);
    pieces.push({
      curve: [
        { x: p0.x - h * Math.sin(a0), y: p0.y + h * Math.cos(a0) },
        { x: p3.x + h * Math.sin(a1), y: p3.y - h * Math.cos(a1) },
        p3,
      ],
    });
  };
  for (let i = 1; i <= count; i++) {
    const k = i % count;
    const c = centres[k];
    const from = cusps[(k - 1 + count) % count];
    const to = cusps[k];
    const start = Math.atan2(from.y - c.y, from.x - c.x);
    const end = Math.atan2(to.y - c.y, to.x - c.x);
    let sweep = (start - end) % TAU;
    if (sweep <= 0) sweep += TAU;
    let remaining = sweep + OVERSHOOT;
    let a = start;
    while (remaining > QUARTER + 1e-9) {
      arc(c, a, -QUARTER);
      a -= QUARTER;
      remaining -= QUARTER;
    }
    arc(c, a, -remaining);
    a -= remaining;
    arc(c, a, OVERSHOOT);
  }
  return pieces;
}

/** PDF path operators (y up) for a cloud through `vertices` (y up). */
export function cloudPdfPath(vertices: Point[], intensity: number): string {
  const p = (q: Point) => `${q.x} ${q.y}`;
  return cloudPieces(vertices, intensity)
    .map((piece) =>
      "move" in piece
        ? `${p(piece.move)} m`
        : `${piece.curve.map(p).join(" ")} c`,
    )
    .join(" ");
}

const fmt = (n: number) => String(Math.round(n * 100) / 100);

/**
 * A cloud through `vertices` on the page as shown (y down): SVG path data
 * and points along it (for the eraser and picking).
 */
export function cloudPath(
  vertices: Point[],
  intensity = CLOUD_INTENSITY,
): { d: string; outline: Point[] } {
  const flip = (q: Point) => ({ x: q.x, y: -q.y });
  const pieces = cloudPieces(vertices.map(flip), intensity);
  const outline: Point[] = [];
  const d = pieces
    .map((piece) => {
      if ("move" in piece) {
        const m = flip(piece.move);
        outline.push(m);
        return `M ${fmt(m.x)} ${fmt(m.y)}`;
      }
      const [c1, c2, end] = piece.curve.map(flip);
      outline.push(end);
      return `C ${fmt(c1.x)} ${fmt(c1.y)} ${fmt(c2.x)} ${fmt(c2.y)} ${fmt(end.x)} ${fmt(end.y)}`;
    })
    .join(" ");
  return { d, outline };
}
