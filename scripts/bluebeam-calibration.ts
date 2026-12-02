/**
 * Bluebeam calibration sheet (slice "match the Hardhat tool chest", engineer
 * 2026-12-03). Writes outputs/bluebeam-calibration.pdf: an A1 sheet of
 * markups written the way Bluebeam writes its own (from the engineer's
 * Hardhat tool chest), at several line widths and text sizes, with no
 * appearance of their own, so Bluebeam draws every one itself. The engineer
 * nudges them all in Bluebeam (forcing a redraw) and saves; reading
 * Bluebeam's drawings back gives its exact sizing rules (arrowheads, cloud
 * scallops, pin circles, text boxes) for the app to copy.
 *
 * Run: node scripts/bluebeam-calibration.ts
 */
import { mkdirSync, writeFileSync } from "node:fs";
import {
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFString,
  StandardFonts,
  rgb,
  type PDFFont,
  type PDFPage,
} from "pdf-lib";

const doc = await PDFDocument.create();
const page = doc.addPage([2384, 1684]);
const label = await doc.embedFont(StandardFonts.Helvetica);
// Helvetica's widths are Arial's (metric twins): used to size text boxes.
const arial: PDFFont = label;
const RED = [1, 0, 0];
const BLUE = [0, 0, 1];

let serial = 0;
const name = () => `CALIB${String((serial += 1)).padStart(11, "0")}`;

function annot(p: PDFPage, dict: Record<string, unknown>, subject: string) {
  const ref = doc.context.register(
    doc.context.obj({
      Type: "Annot",
      F: 4,
      P: p.ref,
      T: PDFString.of("Calibration"),
      Subj: PDFString.of(subject),
      NM: PDFString.of(name()),
      ...dict,
    }),
  );
  p.node.addAnnot(ref);
  return ref;
}

const border = (w: number) => ({ W: w, S: "S", Type: "Border" });
const text = (s: string, x: number, y: number, size = 14) =>
  page.drawText(s, { x, y, size, font: label, color: rgb(0.3, 0.3, 0.3) });

function line(
  x: number,
  y: number,
  w: number,
  colour: number[],
  arrow?: { le: string; les: number },
) {
  const L = [x, y, x + 120, y + 80];
  annot(
    page,
    {
      Subtype: "Line",
      Rect: [x - 20, y - 20, x + 140, y + 100],
      L,
      C: colour,
      BS: border(w),
      SlopeType: 0,
      PitchRun: 12,
      ...(arrow
        ? {
            IT: "LineArrow",
            LE: ["None", arrow.le],
            LES: [0, arrow.les],
            IC: colour,
          }
        : {}),
    },
    arrow ? "Arrow" : "Line",
  );
  text(`W ${w}${arrow ? ` ${arrow.le} LES ${arrow.les}` : ""}`, x, y - 40, 12);
}

function cloud(
  x: number,
  y: number,
  w: number,
  intensity: number,
  width = 160,
  height = 100,
) {
  annot(
    page,
    {
      Subtype: "Polygon",
      IT: "PolygonCloud",
      Vertices: [x, y + height, x, y, x + width, y, x + width, y + height],
      Rect: [x - 20, y - 20, x + width + 20, y + height + 20],
      C: RED,
      BS: border(w),
      BE: { S: "C", I: intensity },
    },
    "Cloud",
  );
  text(`W ${w} I ${intensity} ${width}x${height}`, x, y - 40, 12);
}

const lineHeight = (fs: number) => fs * 1.15;
const margin = 3;

/** A text box (or callout) sized as Bluebeam sizes one for its text. */
function textBox(
  x: number,
  y: number,
  lines: string[],
  fs: number,
  w: number,
  colour: number[],
  opts: { leader?: boolean; circle?: boolean } = {},
) {
  const textW = Math.max(...lines.map((l) => arial.widthOfTextAtSize(l, fs)));
  const boxW = textW + 2 * margin + 2 * w;
  const boxH = lineHeight(fs) * lines.length + 2 * margin + 2 * w;
  // Box at (x, y) bottom left; a leader runs down and left to the tip.
  const tip = { x: x - 70, y: y - 60 };
  const knee = { x: x - 20, y: y + boxH / 2 };
  const rect = opts.leader
    ? [tip.x - 5, tip.y - 5, x + boxW + 5, y + boxH + 5]
    : [x, y, x + boxW, y + boxH];
  const rd = [
    x - rect[0],
    y - rect[1],
    rect[2] - (x + boxW),
    rect[3] - (y + boxH),
  ];
  const hex = (c: number[]) =>
    `#${c
      .map((v) =>
        Math.round(v * 255)
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")}`.toUpperCase();
  const style = `font:Arial ${fs}pt; text-align:left; margin:${margin}pt; line-height:${lineHeight(fs).toFixed(2)}pt; color:${hex(colour)}`;
  annot(
    page,
    {
      Subtype: "FreeText",
      Rect: rect,
      C: [1, 1, 1],
      BS: border(w),
      DA: PDFString.of(`${colour.join(" ")} rg /ArialMT ${fs} Tf`),
      DS: PDFString.of(style),
      RC: PDFHexString.fromText(
        `<?xml version="1.0"?><body xmlns="http://www.w3.org/1999/xhtml" xmlns:xfa="http://www.xfa.org/schema/xfa-data/1.0/" xfa:APIVersion="BluebeamPDFRevu:2018" xfa:spec="2.2.0" style="${style}">${lines.map((l) => `<p>${l}</p>`).join("")}</body>`,
      ),
      Contents: PDFHexString.fromText(lines.join("\r")),
      RD: rd,
      ...(opts.circle ? { Shape: "Circle" } : {}),
      ...(opts.leader
        ? {
            IT: "FreeTextCallout",
            CL: [tip.x, tip.y, knee.x, knee.y, x, y + boxH / 2],
            LE: PDFName.of("OpenArrow"),
            LES: 0.5,
          }
        : {}),
    },
    opts.circle ? "Pin" : opts.leader ? "Callout" : "Text Box",
  );
  text(
    `${opts.circle ? "Pin" : opts.leader ? "Callout" : "Text box"} ${fs}pt W ${w} "${lines.join(" / ")}"`,
    x - 70,
    y - 100,
    12,
  );
}

// Titles.
text(
  "BLUEBEAM CALIBRATION - in Bluebeam: Ctrl+A, press Right arrow then Left arrow, then Save and send the file back.",
  60,
  1630,
  20,
);

// Row 1: lines and arrows.
text("Lines and arrows", 60, 1560, 18);
[1, 2, 4, 8].forEach((w, i) => line(80 + i * 200, 1420, w, RED));
[1, 2, 4, 8].forEach((w, i) =>
  line(900 + i * 200, 1420, w, RED, { le: "OpenArrow", les: 0.5 }),
);
[
  [1, "OpenArrow", 1],
  [4, "OpenArrow", 1],
  [1, "ClosedArrow", 0.5],
  [4, "ClosedArrow", 0.5],
].forEach(([w, le, les], i) =>
  line(1720 + i * 160, 1420, w as number, BLUE, {
    le: le as string,
    les: les as number,
  }),
);

// Row 2: clouds.
text("Clouds", 60, 1300, 18);
cloud(80, 1130, 1, 2);
cloud(330, 1130, 2, 2);
cloud(580, 1130, 4, 2);
cloud(830, 1130, 1, 1);
cloud(1080, 1130, 1, 2, 60, 40);
cloud(1250, 1130, 1, 2, 400, 120);

// Row 3: pins (circle callouts).
text("Pins", 60, 1010, 18);
[
  [8, "A", 1],
  [13, "A", 1],
  [20, "A", 1],
  [30, "A", 1],
  [13, "W", 1],
  [13, "AA", 1],
  [13, "A", 2],
  [13, "A", 4],
].forEach(([fs, letter, w], i) =>
  textBox(
    180 + i * 270,
    860,
    [letter as string],
    fs as number,
    w as number,
    RED,
    {
      leader: true,
      circle: true,
    },
  ),
);

// Row 4: callouts.
text("Callouts", 60, 720, 18);
[
  [8, ["TEXT"], 1],
  [12, ["TEXT"], 1],
  [20, ["TEXT"], 1],
  [12, ["LINE ONE", "LINE TWO"], 1],
  [12, ["TEXT"], 2],
  [12, ["TEXT"], 4],
].forEach(([fs, lines, w], i) =>
  textBox(
    180 + i * 330,
    560,
    lines as string[],
    fs as number,
    w as number,
    RED,
    {
      leader: true,
    },
  ),
);

// Row 5: text boxes.
text("Text boxes", 60, 420, 18);
[
  [8, ["TEXT"], 1],
  [12, ["TEXT"], 1],
  [20, ["TEXT"], 1],
  [12, ["LINE ONE", "LINE TWO"], 1],
  [12, ["TEXT"], 4],
].forEach(([fs, lines, w], i) =>
  textBox(
    120 + i * 330,
    280,
    lines as string[],
    fs as number,
    w as number,
    BLUE,
  ),
);

// Row 6: dimension and polyline.
text("Dimension and polyline", 60, 150, 18);
annot(
  page,
  {
    Subtype: "Line",
    IT: "LineDimension",
    L: [100, 100, 400, 100],
    Rect: [80, 80, 420, 140],
    C: RED,
    IC: RED,
    BS: border(1),
    LE: ["OpenArrow", "OpenArrow"],
    LES: [0.75, 0.75],
    LL: 10,
    LLE: 2,
    Cap: true,
    SlopeType: 0,
    PitchRun: 12,
    DS: PDFString.of(
      "font: Arial 12pt; text-align:center; line-height:13.8pt; color:#FF0000",
    ),
    Contents: PDFHexString.fromText("TEXT"),
  },
  "Dimension",
);
annot(
  page,
  {
    Subtype: "PolyLine",
    Vertices: [600, 60, 660, 150, 720, 80, 780, 140],
    Rect: [580, 40, 800, 170],
    C: RED,
    BS: border(2),
  },
  "PolyLine",
);

mkdirSync("outputs", { recursive: true });
writeFileSync("outputs/bluebeam-calibration.pdf", await doc.save());
console.log("outputs/bluebeam-calibration.pdf");
