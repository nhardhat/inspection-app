import { describe, expect, test } from "vitest";
import { cloudPath, cloudPdfPath } from "./bluebeamCloud";
// Bluebeam's own drawings of the calibration sheet's clouds
// (scripts/bluebeam-calibration.ts, redrawn in Bluebeam by the engineer).
import clouds from "./bluebeamClouds.json";

const ops = (path: string) => {
  const out: { op: string; args: number[] }[] = [];
  let args: number[] = [];
  for (const token of path.trim().split(/\s+/)) {
    if (/^[a-zA-Z]+$/.test(token)) {
      out.push({ op: token, args });
      args = [];
    } else args.push(Number(token));
  }
  return out;
};

describe("Bluebeam clouds", () => {
  test.each(clouds.map((c, i) => [i, c] as const))(
    "cloud %i matches Bluebeam's (to its 7-digit rounding)",
    (_, cloud) => {
      const vertices = [];
      for (let i = 0; i < cloud.vertices.length; i += 2)
        vertices.push({ x: cloud.vertices[i], y: cloud.vertices[i + 1] });
      const ours = ops(cloudPdfPath(vertices, cloud.intensity));
      // Bluebeam ends with S (stroke); the path is ours to stroke.
      const theirs = ops(cloud.bluebeam).filter((o) => o.op !== "S");
      expect(ours.map((o) => o.op)).toEqual(theirs.map((o) => o.op));
      let worst = 0;
      theirs.forEach((o, i) =>
        o.args.forEach((v, j) => {
          worst = Math.max(worst, Math.abs(v - ours[i].args[j]));
        }),
      );
      expect(worst).toBeLessThan(0.002);
    },
  );

  test("on the page (y down) it's the same cloud, turned over", () => {
    const box = [
      { x: 0, y: 0 },
      { x: 160, y: 0 },
      { x: 160, y: 100 },
      { x: 0, y: 100 },
    ];
    const { d, outline } = cloudPath(box);
    expect(d.startsWith("M ")).toBe(true);
    expect(d).not.toMatch(/Z/);
    // 520 pt round at intensity 2: 36 scallops, ending where it started.
    expect(outline.at(-1)!.x).toBeCloseTo(outline[0].x, 1);
    expect(outline.at(-1)!.y).toBeCloseTo(outline[0].y, 1);
    // Scallops bulge outwards: above the top edge.
    expect(Math.min(...outline.map((p) => p.y))).toBeLessThan(-3);
  });
});
