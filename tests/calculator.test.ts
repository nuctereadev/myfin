import { describe, expect, it } from "vitest";
import {
  calcAdd,
  calcDiv,
  calcEvaluate,
  calcMul,
  calcSub,
  clampPosition,
  formatDisplay,
  formatScaled,
  parseDecimal,
  resolveRelease,
  shouldHideOnRelease,
} from "@/lib/calculator";

describe("floating calculator — decimal arithmetic", () => {
  it("adds decimals without float drift", () => {
    expect(calcAdd("0.1", "0.2")).toBe("0.3");
    expect(calcAdd("9.9", "0.1")).toBe("10");
    expect(calcAdd("999999999999", "1")).toBe("1000000000000");
  });

  it("subtracts and multiplies decimals", () => {
    expect(calcSub("9.9", "0.1")).toBe("9.8");
    expect(calcMul("9.9", "0.1")).toBe("0.99");
    expect(calcMul("12.5", "4")).toBe("50");
  });

  it("divides with decimal precision and rejects division by zero", () => {
    expect(calcDiv("10", "4")).toBe("2.5");
    expect(calcDiv("1", "3")).toBe("0.3333");
    expect(calcDiv("5", "0")).toBeNull();
  });

  it("evaluates the four operations through one entry point", () => {
    expect(calcEvaluate("8", "add", "2")?.ok).toBe(true);
    if (calcEvaluate("8", "add", "2")?.ok) expect((calcEvaluate("8", "add", "2") as { result: string }).result).toBe("10");
    expect(calcEvaluate("8", "sub", "3")?.ok).toBe(true);
    expect(calcEvaluate("8", "mul", "3")?.ok).toBe(true);
    expect(calcEvaluate("8", "div", "2")?.ok).toBe(true);
    expect(calcEvaluate("5", "div", "0")).toEqual({ ok: false, error: "صفر" });
  });

  it("parses and formats scaled decimals", () => {
    expect(parseDecimal("12.34")).toEqual({ value: 1234n, scale: 2 });
    expect(formatScaled(1234n, 2)).toBe("12.34");
    expect(formatScaled(-1234n, 2)).toBe("-12.34");
  });

  it("groups the integer part with thousands separators for display", () => {
    expect(formatDisplay("2000000")).toBe("2,000,000");
    expect(formatDisplay("1234")).toBe("1,234");
    expect(formatDisplay("12")).toBe("12");
    expect(formatDisplay("0")).toBe("0");
    expect(formatDisplay("0.5")).toBe("0.5");
    expect(formatDisplay("1234.5678")).toBe("1,234.5678");
    expect(formatDisplay("-1234")).toBe("-1,234");
    expect(formatDisplay("0.")).toBe("0.");
  });
});

describe("floating calculator — flick to hide", () => {
  it("does not hide on a slow or weak release", () => {
    expect(
      shouldHideOnRelease({
        x: 100,
        y: 200,
        width: 300,
        height: 340,
        vx: 0.2,
        vy: 0.05,
        viewportWidth: 390,
      }),
    ).toBe(false);
  });

  it("hides when released leftwards with a strong flick near the left edge", () => {
    expect(
      shouldHideOnRelease({
        x: 6,
        y: 200,
        width: 300,
        height: 340,
        vx: -1.8,
        vy: 0.05,
        viewportWidth: 390,
      }),
    ).toBe(true);
  });

  it("hides when released rightwards with a strong flick near the right edge", () => {
    expect(
      shouldHideOnRelease({
        x: 390 - 300 - 6,
        y: 200,
        width: 300,
        height: 340,
        vx: 1.8,
        vy: 0.05,
        viewportWidth: 390,
      }),
    ).toBe(true);
  });

  it("snaps without hiding when released gently near an edge", () => {
    expect(
      shouldHideOnRelease({
        x: 6,
        y: 200,
        width: 300,
        height: 340,
        vx: -0.3,
        vy: 0.05,
        viewportWidth: 390,
      }),
    ).toBe(false);
  });
});

describe("floating calculator — position clamping", () => {
  it("keeps positions inside the viewport", () => {
    const clamped = clampPosition({ x: -40, y: 900 }, "left", 280, 340, 390, 800);
    expect(clamped?.x).toBe(0);
    expect(clamped?.y).toBeLessThanOrEqual(460);
  });

  it("clamps right-edge positions", () => {
    const clamped = clampPosition({ x: 9999, y: -5 }, "right", 280, 340, 390, 800);
    expect(clamped?.x).toBe(390 - 280);
    expect(clamped?.y).toBe(0);
  });
});

describe("floating calculator — release docking", () => {
  const base = { width: 300, height: 340, viewportWidth: 390, viewportHeight: 800 };

  it("hides and docks left on a strong leftward flick near the left edge", () => {
    const result = resolveRelease({ ...base, x: 6, y: 200, vx: -1.8, vy: 0.05 });
    expect(result).toEqual({
      edge: "left",
      position: { x: 0, y: 200 },
      hide: true,
    });
  });

  it("hides and docks right on a strong rightward flick near the right edge", () => {
    const result = resolveRelease({ ...base, x: 390 - 300 - 6, y: 140, vx: 1.8, vy: 0.05 });
    expect(result.edge).toBe("right");
    expect(result.hide).toBe(true);
    expect(result.position).toEqual({ x: 90, y: 140 });
  });

  it("docks open (no hide) when released gently near the left edge", () => {
    const result = resolveRelease({ ...base, x: 10, y: 320, vx: -0.2, vy: 0.05 });
    expect(result).toEqual({
      edge: "left",
      position: { x: 0, y: 320 },
      hide: false,
    });
  });

  it("keeps the vertical position where the user dropped it", () => {
    const result = resolveRelease({ ...base, x: 80, y: 250, vx: 0.2, vy: 0.05 });
    expect(result.edge).toBe("right");
    expect(result.hide).toBe(false);
    expect(result.position.y).toBe(250);
  });

  it("stays free-floating in the middle of the screen", () => {
    const wide = { width: 300, height: 340, viewportWidth: 1000, viewportHeight: 800 };
    const result = resolveRelease({ ...wide, x: 350, y: 300, vx: -0.1, vy: 0.05 });
    expect(result).toEqual({
      edge: null,
      position: { x: 350, y: 300 },
      hide: false,
    });
  });

  it("clamps vertical overflow so the widget never leaves the screen", () => {
    const result = resolveRelease({ ...base, x: 0, y: 2000, vx: -0.2, vy: 0.05 });
    expect(result.position.y).toBeLessThanOrEqual(800 - 340);
    const low = resolveRelease({ ...base, x: 0, y: -80, vx: -0.2, vy: 0.05 });
    expect(low.position.y).toBe(0);
  });
});
