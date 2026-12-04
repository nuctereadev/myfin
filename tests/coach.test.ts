import { describe, expect, it } from "vitest";
import {
  buildSpotlightClip,
  centerTip,
  placeTip,
  roundedRectPath,
} from "@/lib/coach";

describe("coach — spotlight geometry", () => {
  it("builds a rounded-rectangle path", () => {
    expect(roundedRectPath(0, 0, 100, 50, 0)).toBe(
      "M0,0 L100,0 Q100,0 100,0 L100,50 Q100,50 100,50 L0,50 Q0,50 0,50 L0,0 Q0,0 0,0 Z",
    );
    expect(roundedRectPath(0, 0, 100, 50, 10)).toBe(
      "M10,0 L90,0 Q100,0 100,10 L100,40 Q100,50 90,50 L10,50 Q0,50 0,40 L0,10 Q0,0 10,0 Z",
    );
  });

  it("clamps the corner radius to the rectangle half-size", () => {
    expect(roundedRectPath(0, 0, 20, 20, 99)).toBe(
      "M10,0 L10,0 Q20,0 20,10 L20,10 Q20,20 10,20 L10,20 Q0,20 0,10 L0,10 Q0,0 10,0 Z",
    );
  });

  it("wraps the hole in an evenodd clip-path over the full viewport", () => {
    const clip = buildSpotlightClip(500, 700, { x: 10, y: 20, w: 100, h: 40 }, 8);
    expect(clip.startsWith('path(evenodd, "M0,0 L500,0 L500,700 L0,700 Z ')).toBe(true);
    expect(clip).toContain(roundedRectPath(10, 20, 100, 40, 8));
    expect(clip.endsWith('")')).toBe(true);
  });

  it("places the tip below the target when it fits", () => {
    const pos = placeTip({ x: 100, y: 100, w: 200, h: 80 }, 500, 700, 300, 160);
    expect(pos.top).toBe(100 + 80 + 14);
    expect(pos.left).toBe(100 + 100 - 150);
  });

  it("moves the tip above when there is no room below", () => {
    const pos = placeTip({ x: 100, y: 550, w: 200, h: 80 }, 500, 700, 300, 160);
    expect(pos.top).toBe(550 - 14 - 160);
  });

  it("centers the tip when no target exists", () => {
    expect(centerTip(500, 700, 300, 160)).toEqual({ left: 100, top: 270 });
  });
});
