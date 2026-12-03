import { northrop } from "../../brand/northrop";
import type { ItemArrow, ItemKind } from "../../db/types";
import { pinLayout } from "../markup/bluebeamGeometry";
import { measureArial } from "../markup/measureText";
import { PIN_ARROW, arrowShape } from "./arrows";
import { useViewerCoords } from "./viewer/viewerCoords";

interface PinItem {
  id: string;
  kind: ItemKind;
  letter: string;
  selected?: boolean;
  /** Pin position, normalised on the page. */
  x: number;
  y: number;
  arrows: ItemArrow[];
}

/**
 * Pins and their arrows on a page, drawn in page units as Bluebeam's pin
 * tool draws them (SPEC 5b), so they zoom with the drawing and match the
 * exported PDF and Bluebeam exactly. Touch goes to the pin buttons laid
 * over them (DocumentViewer), which are see-through.
 */
export function ArrowsOverlay({ items }: { items: PinItem[] }) {
  const { pageSize } = useViewerCoords();
  const { width, height } = pageSize;
  return (
    <svg
      className="arrows-overlay"
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      aria-hidden="true"
    >
      {items.map((item) => {
        const pin = pinLayout(
          { x: item.x * width, y: item.y * height },
          measureArial(item.letter, 13),
        );
        const colour =
          item.kind === "instruction"
            ? northrop.colours.red
            : northrop.markup.blue;
        const shapes = item.arrows.flatMap((arrow) => {
          const shape = arrowShape(
            pin.centre,
            { x: arrow.x * width, y: arrow.y * height },
            pin.radius,
          );
          return shape ? [{ id: arrow.id, shape }] : [];
        });
        const points = (list: { x: number; y: number }[]) =>
          list.map((p) => `${p.x},${p.y}`).join(" ");
        return (
          <g key={item.id} data-testid="pin-drawing" stroke={colour}>
            {shapes.map(({ id, shape }) => (
              <g
                key={id}
                data-testid="arrow"
                fill="none"
                strokeWidth={PIN_ARROW.width}
              >
                <polyline points={points(shape.line)} />
                <polyline points={points(shape.head)} />
              </g>
            ))}
            {item.selected && (
              <circle
                cx={pin.centre.x}
                cy={pin.centre.y}
                r={pin.radius + 4}
                fill="none"
                stroke={northrop.colours.maroon}
                strokeWidth={2.5}
              />
            )}
            <circle
              cx={pin.centre.x}
              cy={pin.centre.y}
              r={pin.radius}
              fill="#fff"
              strokeWidth={pin.lineWidth}
            />
            <text
              x={pin.text.x}
              y={pin.text.y}
              fontFamily="Arial, Helvetica, sans-serif"
              fontSize={pin.fontSize}
              fill={colour}
              stroke="none"
            >
              {item.letter}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
