/**
 * Editable PDF for Bluebeam (spike, feedback round 1 item 7): a drawing
 * page's markup, pins, arrows and notes box as real PDF annotations, so
 * they show in Bluebeam's Markups list and can be moved and edited.
 *
 * Each annotation's look (its appearance stream) is drawn by the same code
 * that burns markup into the normal export (drawMarkup.ts), onto a scratch
 * page that becomes the annotation's form XObject, so it looks the same in
 * any viewer until it's edited. The annotation's own geometry (InkList,
 * Vertices, L, CL...) is what Bluebeam uses when it redraws one.
 */
import {
  PDFArray,
  PDFContentStream,
  PDFDict,
  PDFHexString,
  PDFName,
  PDFPage,
  PDFRef,
  PDFString,
  rgb,
  type PDFDocument,
} from "pdf-lib";
import { northrop } from "../../../brand/northrop";
import type { Markup } from "../../../db/types";
import { arrowShape } from "../../drawings/arrows";
import { defaultBoxPosition } from "../../drawings/observationBox";
import type { Point } from "../../drawings/viewer/viewTransform";
import { layoutCallout } from "../../markup/calloutGeometry";
import {
  SHAPE_FILL_OPACITY,
  drawMark,
  isFilled,
  isHighlight,
  markStyle,
  rotatePoint,
  boxCentre,
  toPagePoints,
} from "../../markup/markGeometry";
import { toEncodable } from "../../memo/pdf/text";
import {
  drawMarks,
  drawNotesBox,
  drawPin,
  drawPinArrows,
  type MarkupFonts,
  type PageMarkup,
} from "../drawMarkup";
import {
  layoutNotesBox,
  pageView,
  pinMetrics,
  type PageView,
} from "../markupGeometry";
import type { PagePin } from "../packContents";

type Size = { width: number; height: number };

/**
 * Moved markups are redrawn by Bluebeam from their dictionaries, so they
 * follow how Bluebeam writes its own (round 4, from the engineer's
 * reference PDF and tool chests, 2026-12-03): fill opacity as FillOpacity
 * (it ignores ca), groups by GroupNesting names, arrowhead size as LES, a
 * text box's border and leader in its text colour (DA rg), C its fill, and
 * pins as circle callouts (Shape Circle). "stamp": every markup a stamp,
 * which Bluebeam never redraws (looks stay; can't be restyled there).
 */
export type SpikeVariant = "bluebeam" | "stamp";

/** Bluebeam's arrowhead size (LES) for the app's arrows. */
const HEAD_SIZE = 0.5;

/** An annotation name like Bluebeam's: 16 capital letters. */
function newName(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return String.fromCharCode(...[...bytes].map((b) => 65 + (b % 26)));
}

interface Ctx {
  doc: PDFDocument;
  page: PDFPage;
  view: PageView;
  size: Size;
  author: string;
  fonts: MarkupFonts;
  now: Date;
  variant: SpikeVariant;
}

const rgbOf = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};
const KIND_HEX = {
  instruction: northrop.colours.red,
  observation: northrop.markup.blue,
} as const;

/** A shown-page point (y down) in the PDF's own space. */
function toPdf(ctx: Ctx, p: Point): [number, number] {
  const x = p.x;
  const y = ctx.size.height - p.y;
  const [a, b, c, d, e, f] = ctx.view.matrix;
  return [a * x + c * y + e, b * x + d * y + f];
}

const flat = (ctx: Ctx, points: Point[]) =>
  points.flatMap((p) => toPdf(ctx, p));

/** Every coordinate pair in path data (M, L, C and Z only). */
function pathPoints(d: string | null): Point[] {
  if (!d) return [];
  const n = d
    .split(/[\sMLCZ]+/)
    .filter(Boolean)
    .map(Number);
  const out: Point[] = [];
  for (let i = 0; i + 1 < n.length; i += 2) out.push({ x: n[i], y: n[i + 1] });
  return out;
}

/**
 * The bounds of `points` (shown page, y down) plus `pad`: the appearance's
 * BBox (shown page, y up) and the annotation's Rect (PDF space).
 */
function bounds(ctx: Ctx, points: Point[], pad: number) {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => ctx.size.height - p.y);
  const bbox = [
    Math.min(...xs) - pad,
    Math.min(...ys) - pad,
    Math.max(...xs) + pad,
    Math.max(...ys) + pad,
  ];
  const [a, b, c, d, e, f] = ctx.view.matrix;
  const corners = [
    [bbox[0], bbox[1]],
    [bbox[2], bbox[1]],
    [bbox[2], bbox[3]],
    [bbox[0], bbox[3]],
  ].map(([x, y]) => [a * x + c * y + e, b * x + d * y + f]);
  const rect = [
    Math.min(...corners.map((p) => p[0])),
    Math.min(...corners.map((p) => p[1])),
    Math.max(...corners.map((p) => p[0])),
    Math.max(...corners.map((p) => p[1])),
  ];
  return { bbox, rect };
}

/**
 * An appearance stream: `draw` paints on a scratch page the size of the
 * shown page (y up), which becomes a form XObject clipped to `bbox`.
 */
function appearance(
  ctx: Ctx,
  bbox: number[],
  draw: (page: PDFPage) => void,
): PDFRef {
  const scratch = PDFPage.create(ctx.doc);
  scratch.setSize(ctx.size.width, ctx.size.height);
  draw(scratch);
  const contents = scratch.node.Contents();
  const ref =
    contents instanceof PDFArray
      ? contents.get(0)
      : scratch.node.get(PDFName.of("Contents"));
  if (!(ref instanceof PDFRef)) throw new Error("No appearance drawn");
  const stream = ctx.doc.context.lookup(ref) as PDFContentStream;
  stream.dict.set(PDFName.of("Type"), PDFName.of("XObject"));
  stream.dict.set(PDFName.of("Subtype"), PDFName.of("Form"));
  stream.dict.set(PDFName.of("BBox"), ctx.doc.context.obj(bbox));
  stream.dict.set(PDFName.of("Matrix"), ctx.doc.context.obj(ctx.view.matrix));
  stream.dict.set(PDFName.of("Resources"), scratch.node.Resources()!);
  ctx.doc.context.delete(scratch.ref);
  return ref;
}

interface AnnotSpec {
  subtype: string;
  subject: string;
  rect: number[];
  ap: PDFRef;
  colour: string;
  width?: number;
  contents?: string;
  /** Group with this annotation (moves with it in Bluebeam, we hope). */
  groupWith?: PDFRef;
  extra?: Record<string, unknown>;
}

function addAnnot(ctx: Ctx, spec: AnnotSpec): PDFRef {
  const { context } = ctx.doc;
  const stamp = ctx.variant === "stamp";
  const dict = context.obj({
    Type: "Annot",
    Subtype: stamp ? "Stamp" : spec.subtype,
    Rect: spec.rect,
    NM: PDFString.of(newName()),
    T: PDFHexString.fromText(ctx.author),
    Subj: PDFHexString.fromText(spec.subject),
    M: PDFString.fromDate(ctx.now),
    CreationDate: PDFString.fromDate(ctx.now),
    F: 4,
    C: rgbOf(spec.colour),
    P: ctx.page.ref,
    AP: { N: spec.ap },
    ...(spec.width !== undefined && !stamp
      ? { BS: { Type: "Border", W: spec.width, S: "S" } }
      : {}),
    ...(stamp ? { Name: "Hardhat" } : (spec.extra ?? {})),
  }) as PDFDict;
  if (spec.contents !== undefined)
    dict.set(PDFName.of("Contents"), PDFHexString.fromText(spec.contents));
  if (spec.groupWith && !stamp) {
    // As Bluebeam groups: the member points at the group's first markup
    // (IRT, RT Group), which lists every member's name in GroupNesting.
    dict.set(PDFName.of("IRT"), spec.groupWith);
    dict.set(PDFName.of("RT"), PDFName.of("Group"));
    const head = context.lookup(spec.groupWith, PDFDict);
    const nameOf = (d: PDFDict) =>
      PDFName.of(d.lookup(PDFName.of("NM"), PDFString).asString());
    let nesting = head.lookupMaybe(PDFName.of("GroupNesting"), PDFArray);
    if (!nesting) {
      nesting = context.obj([
        head.lookup(PDFName.of("Subj")),
        nameOf(head),
      ]) as PDFArray;
      head.set(PDFName.of("GroupNesting"), nesting);
    }
    nesting.push(nameOf(dict));
  }
  const ref = context.register(dict);
  ctx.page.node.addAnnot(ref);
  return ref;
}

const SUBJECTS: Record<Markup["tool"], string> = {
  pen: "Pen",
  highlighter: "Highlighter",
  line: "Line",
  arrow: "Arrow",
  rect: "Rectangle",
  ellipse: "Ellipse",
  cloud: "Cloud",
  polygon: "Polygon",
  oval: "Oval",
  text: "Callout",
};

/** A closed shape's light fill: Bluebeam's own fill opacity key. */
function fillOf(colour: string): Record<string, unknown> {
  return { IC: rgbOf(colour), FillOpacity: SHAPE_FILL_OPACITY };
}

function annotateMark(ctx: Ctx, mark: Markup) {
  if (mark.tool === "text") return annotateCallout(ctx, mark);
  const { size } = ctx;
  const style = markStyle(mark, size);
  const drawing = drawMark(mark, size);
  const pts = [...pathPoints(drawing.d), ...pathPoints(drawing.head)];
  if (pts.length === 0) return;
  const { bbox, rect } = bounds(ctx, pts, style.width / 2 + 1);
  const ap = appearance(ctx, bbox, (p) =>
    drawMarks(p, [mark], size, ctx.fonts),
  );
  const subject = isHighlight(mark)
    ? `Highlight ${SUBJECTS[mark.tool].toLowerCase()}`
    : SUBJECTS[mark.tool];
  const base = { subject, rect, ap, colour: style.colour, width: style.width };
  const fill = isFilled(mark, drawing) ? fillOf(style.colour) : {};
  const highlight = isHighlight(mark)
    ? { CA: style.opacity, BM: "Multiply" }
    : {};
  const page = toPagePoints(mark.points, size);
  // A turned box shape's corners.
  const corners = () => {
    const [a, b] = [page[0], page[page.length - 1]];
    const level = [
      { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y) },
      { x: Math.max(a.x, b.x), y: Math.min(a.y, b.y) },
      { x: Math.max(a.x, b.x), y: Math.max(a.y, b.y) },
      { x: Math.min(a.x, b.x), y: Math.max(a.y, b.y) },
    ];
    const c = boxCentre(page);
    return level.map((p) => rotatePoint(p, c, mark.rotation ?? 0));
  };
  switch (mark.tool) {
    case "pen":
    case "highlighter":
      addAnnot(ctx, {
        ...base,
        subtype: "Ink",
        extra: { InkList: [flat(ctx, drawing.outline)], ...highlight },
      });
      return;
    case "line":
    case "arrow":
      addAnnot(ctx, {
        ...base,
        subtype: "Line",
        extra: {
          L: flat(ctx, [page[0], page[page.length - 1]]),
          LE: ["None", mark.tool === "arrow" ? "ClosedArrow" : "None"],
          ...(mark.tool === "arrow"
            ? { IT: "LineArrow", LES: [0, HEAD_SIZE] }
            : {}),
          IC: rgbOf(style.colour),
          ...highlight,
        },
      });
      return;
    case "rect":
    case "ellipse":
      if (!mark.rotation) {
        addAnnot(ctx, {
          ...base,
          subtype: mark.tool === "rect" ? "Square" : "Circle",
          extra: { ...fill, ...highlight },
        });
        return;
      }
      addAnnot(ctx, {
        ...base,
        subtype: "Polygon",
        extra: {
          Vertices: flat(
            ctx,
            mark.tool === "rect" ? corners() : drawing.outline.slice(0, -1),
          ),
          ...fill,
          ...highlight,
        },
      });
      return;
    case "cloud":
      addAnnot(ctx, {
        ...base,
        subtype: "Polygon",
        extra: {
          Vertices: flat(ctx, corners()),
          BE: { S: "C", I: 2 },
          IT: "PolygonCloud",
          ...fill,
          ...highlight,
        },
      });
      return;
    case "polygon":
    case "oval":
      addAnnot(ctx, {
        ...base,
        subtype: "Polygon",
        extra: {
          Vertices: flat(
            ctx,
            mark.tool === "polygon" ? page : drawing.outline.slice(0, -1),
          ),
          ...fill,
          ...highlight,
        },
      });
      return;
  }
}

function annotateCallout(ctx: Ctx, mark: Markup) {
  const { size, fonts } = ctx;
  const font = fonts.regular;
  const { box, metrics, leader } = layoutCallout(mark, size, (t, s) =>
    font.widthOfTextAtSize(toEncodable(t, font), s),
  );
  const corners = [
    { x: box.x, y: box.y },
    { x: box.x + box.width, y: box.y + box.height },
  ];
  const pts = [
    ...corners,
    ...(leader ? [...leader.points, ...leader.head] : []),
  ];
  const { bbox, rect } = bounds(ctx, pts, metrics.border);
  const ap = appearance(ctx, bbox, (p) => drawMarks(p, [mark], size, fonts));
  // The text box inside Rect: left, bottom, right, top insets.
  const inner = bounds(ctx, corners, 0).rect;
  const rd = [
    inner[0] - rect[0],
    inner[1] - rect[1],
    rect[2] - inner[2],
    rect[3] - inner[3],
  ];
  const [r, g, b] = rgbOf(mark.colour);
  const fs = metrics.fontSize.toFixed(2);
  // Bluebeam fills a text box with C (round 1: the text vanished into it),
  // so C is white; it draws the border and leader in the text colour.
  addAnnot(ctx, {
    subtype: "FreeText",
    subject: "Callout",
    rect,
    ap,
    colour: "#ffffff",
    width: metrics.border,
    contents: mark.text ?? "",
    extra: {
      DA: PDFString.of(`${r} ${g} ${b} rg /Helv ${fs} Tf`),
      DS: PDFString.of(
        `font: Helvetica ${fs}pt; text-align:left; color:${mark.colour}`,
      ),
      IC: [r, g, b],
      RD: rd,
      ...(leader
        ? {
            IT: "FreeTextCallout",
            // Tip, elbow, then where it leaves the box.
            CL: flat(ctx, [
              leader.head[0],
              ...(leader.points.length > 2 ? [leader.points[1]] : []),
              leader.points[0],
            ]),
            LE: "ClosedArrow",
            LES: HEAD_SIZE,
          }
        : {}),
    },
  });
}

function annotateNotesBox(ctx: Ctx, markup: PageMarkup) {
  const { size, fonts } = ctx;
  const font = (bold: boolean) => (bold ? fonts.bold : fonts.regular);
  const layout = layoutNotesBox(
    markup.boxLines,
    size,
    (text, bold, s) =>
      font(bold).widthOfTextAtSize(toEncodable(text, font(bold)), s),
    markup.box ?? {},
  );
  const at = markup.box ?? defaultBoxPosition(size);
  const left = at.x * size.width;
  const top = at.y * size.height;
  const { bbox, rect } = bounds(
    ctx,
    [
      { x: left, y: top },
      { x: left + layout.width, y: top + layout.height },
    ],
    0,
  );
  const ap = appearance(ctx, bbox, (p) => drawNotesBox(p, markup, size, fonts));
  const colour = (tone: string) =>
    tone === "header"
      ? northrop.markup.header
      : tone === "instruction"
        ? northrop.colours.red
        : northrop.markup.blue;
  const escape = (t: string) =>
    t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const fs = layout.fontSize.toFixed(2);
  // Rich text keeps each line's colour and weight if Bluebeam redraws it.
  const rc =
    `<?xml version="1.0"?><body xmlns="http://www.w3.org/1999/xhtml" xmlns:xfa="http://www.xfa.org/schema/xfa-data/1.0/" xfa:APIVersion="Acrobat:11.0.0" xfa:spec="2.0.2" style="font-size:${fs}pt;font-family:Helvetica">` +
    markup.boxLines
      .map(
        (l) =>
          `<p style="color:${colour(l.tone)};font-weight:${l.style === "item" ? "normal" : "bold"}">${escape(l.text)}</p>`,
      )
      .join("") +
    "</body>";
  addAnnot(ctx, {
    subtype: "FreeText",
    subject: "Notes box",
    rect,
    ap,
    colour: "#ffffff",
    width: layout.borderWidth,
    contents: markup.boxLines.map((l) => l.text).join("\n"),
    extra: {
      // The border takes the text colour: blue, like the app's box; RC
      // keeps each line's own colour.
      DA: PDFString.of(
        `${rgbOf(northrop.markup.blue).join(" ")} rg /Helv ${fs} Tf`,
      ),
      DS: PDFString.of(`font: Helvetica ${fs}pt; text-align:left`),
      RC: PDFHexString.fromText(rc),
    },
  });
}

/**
 * A pin and its arrows, as the engineer's Bluebeam pin tool: a callout
 * shaped as a circle (Shape Circle), white inside, with the letter, border
 * and leader in the kind's colour (Bluebeam draws a callout's border and
 * leader in its text colour, so a filled pin with a white letter would get
 * a white leader). The first arrow is the leader, so it moves with the pin
 * and its tip can be dragged; further arrows are lines grouped with it.
 * On the stamp page the pin and its arrows are one stamp, as in the app.
 */
function annotatePin(ctx: Ctx, item: PagePin) {
  const { size, fonts } = ctx;
  const pm = pinMetrics(size);
  const centre = { x: item.x * size.width, y: item.y * size.height };
  const disc = [
    { x: centre.x - pm.radius, y: centre.y - pm.radius },
    { x: centre.x + pm.radius, y: centre.y + pm.radius },
  ];
  const name = `${item.kind === "instruction" ? "Instruction" : "Observation"} ${item.letter}`;
  const colour = KIND_HEX[item.kind];
  const arrowWidth = Math.min(size.width, size.height) * 0.0025;
  const arrows = item.arrows.flatMap((arrow) => {
    const tip = { x: arrow.x * size.width, y: arrow.y * size.height };
    const shape = arrowShape(centre, tip, size);
    return shape ? [{ arrow, shape }] : [];
  });
  const shapePoints = (list: typeof arrows) =>
    list.flatMap(({ shape }) => [...shape.line, ...shape.head]);
  const pad = pm.borderWidth + arrowWidth;

  if (ctx.variant === "stamp") {
    const { bbox, rect } = bounds(ctx, [...disc, ...shapePoints(arrows)], pad);
    const ap = appearance(ctx, bbox, (p) => {
      drawPinArrows(p, item, size);
      drawPin(p, item, size, fonts);
    });
    addAnnot(ctx, {
      subtype: "Stamp",
      subject: "Pin",
      rect,
      ap,
      colour,
      contents: name,
    });
    return;
  }

  const [first, ...rest] = arrows;
  const lead = first ? [first] : [];
  const { bbox, rect } = bounds(ctx, [...disc, ...shapePoints(lead)], pad);
  const [r, g, b] = rgbOf(colour);
  const kind = rgb(r, g, b);
  // Looks as Bluebeam will draw it: white circle, letter and border in the
  // kind's colour, then the leader.
  const ap = appearance(ctx, bbox, (p) => {
    drawPinArrows(p, { ...item, arrows: lead.map((a) => a.arrow) }, size);
    const at = { x: centre.x, y: size.height - centre.y };
    p.drawCircle({
      ...at,
      size: pm.radius,
      color: rgb(1, 1, 1),
      borderColor: kind,
      borderWidth: arrowWidth,
    });
    const letter = toEncodable(item.letter, fonts.bold);
    const fontSize = Math.min(
      pm.fontSize,
      (pm.radius * 1.5) / (fonts.bold.widthOfTextAtSize(letter, 1) || 1),
    );
    p.drawText(letter, {
      x: at.x - fonts.bold.widthOfTextAtSize(letter, fontSize) / 2,
      y: at.y - fonts.bold.heightAtSize(fontSize, { descender: false }) / 2,
      size: fontSize,
      font: fonts.bold,
      color: kind,
    });
  });
  const inner = bounds(ctx, disc, 0).rect;
  const rd = [
    inner[0] - rect[0],
    inner[1] - rect[1],
    rect[2] - inner[2],
    rect[3] - inner[3],
  ];
  const fs = pm.fontSize.toFixed(2);
  const style = `font:bold Helvetica ${fs}pt; text-align:center; text-valign:middle; margin:0pt; color:${colour}`;
  const pin = addAnnot(ctx, {
    subtype: "FreeText",
    subject: `${name} pin`,
    rect,
    ap,
    colour: "#ffffff",
    width: arrowWidth,
    contents: item.letter,
    extra: {
      DA: PDFString.of(`${r} ${g} ${b} rg /Helv ${fs} Tf`),
      DS: PDFString.of(style),
      RC: PDFHexString.fromText(
        `<?xml version="1.0"?><body xmlns="http://www.w3.org/1999/xhtml" xmlns:xfa="http://www.xfa.org/schema/xfa-data/1.0/" xfa:APIVersion="BluebeamPDFRevu:2018" xfa:spec="2.2.0" style="${style}"><p style="text-align:center; font-weight:bold">${item.letter}</p></body>`,
      ),
      Shape: "Circle",
      RD: rd,
      ...(first
        ? {
            IT: "FreeTextCallout",
            // Tip, elbow, then the pin's centre.
            CL: flat(ctx, [
              first.shape.head[0],
              ...first.shape.line.slice(1, -1).reverse(),
              centre,
            ]),
            LE: "ClosedArrow",
            LES: HEAD_SIZE,
          }
        : {}),
    },
  });
  for (const { arrow, shape } of rest) {
    const one = { ...item, arrows: [arrow] };
    const a = bounds(ctx, [...shape.line, ...shape.head], arrowWidth);
    const arrowAp = appearance(ctx, a.bbox, (p) => drawPinArrows(p, one, size));
    const ends = {
      LE: ["None", "ClosedArrow"],
      LES: [0, HEAD_SIZE],
      IC: [r, g, b],
    };
    const elbow = shape.line.slice(1, -1);
    addAnnot(ctx, {
      subtype: elbow.length ? "PolyLine" : "Line",
      subject: "Pin arrow",
      rect: a.rect,
      ap: arrowAp,
      colour,
      width: arrowWidth,
      contents: name,
      groupWith: pin,
      extra: elbow.length
        ? { Vertices: flat(ctx, [centre, ...elbow, shape.head[0]]), ...ends }
        : { L: flat(ctx, [centre, shape.head[0]]), IT: "LineArrow", ...ends },
    });
  }
  // The pin on top of its other arrows, as in the app.
  if (rest.length > 0) {
    const annots = ctx.page.node.Annots()!;
    annots.remove(annots.indexOf(pin)!);
    annots.push(pin);
  }
}

/**
 * The editable counterpart of drawPageMarkup: the same marks, notes box,
 * arrows and pins, as annotations, in the same stacking order.
 */
export function annotatePageMarkup(
  page: PDFPage,
  markup: PageMarkup,
  fonts: MarkupFonts,
  author: string,
  variant: SpikeVariant = "bluebeam",
): void {
  const view = pageView(page.getCropBox(), page.getRotation().angle);
  const ctx: Ctx = {
    doc: page.doc,
    page,
    view,
    size: { width: view.width, height: view.height },
    author: author || northrop.name,
    fonts,
    now: new Date(),
    variant,
  };
  for (const mark of markup.marks) annotateMark(ctx, mark);
  if (markup.pins.length > 0 || markup.boxLines.length > 1)
    annotateNotesBox(ctx, markup);
  for (const item of markup.pins) annotatePin(ctx, item);
}
