/**
 * Pure helpers for the Pro floating calculator (MiAD "Floating Calculator").
 * Kept DB- and React-free so they are unit-testable and framework-light.
 */

export type CalcOp = "add" | "sub" | "mul" | "div";

export interface ScaledValue {
  value: bigint;
  scale: number;
}

const FLICK_VELOCITY_MIN = 0.45; // px per ms — below this is a normal drag
const FLICK_EDGE_MARGIN = 28; // px — release zone near the screen edge

export function parseDecimal(input: string): ScaledValue {
  const raw = input.trim();
  if (!/^-?\d*(\.\d*)?$/.test(raw) || raw === "" || raw === "-") {
    throw new Error("invalid decimal");
  }
  const negative = raw.startsWith("-");
  const [intPart = "0", fracPart = ""] = raw.replace("-", "").split(".");
  const scale = fracPart.length;
  const value =
    BigInt(intPart || "0") * 10n ** BigInt(scale) + BigInt(fracPart || "0");
  return { value: negative ? -value : value, scale };
}

export function formatScaled(value: bigint, scale: number): string {
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const digits = abs.toString().padStart(scale + 1, "0");
  const intPart = scale > 0 ? digits.slice(0, digits.length - scale) : digits;
  const fracPart = scale > 0 ? digits.slice(digits.length - scale) : "";
  const fraction = fracPart.replace(/0+$/, "");
  const result = fraction ? `${intPart}.${fraction}` : intPart;
  const normalized = result.replace(/\.0+$/, "");
  const signed = negative && normalized !== "0" ? `-${normalized}` : normalized;
  return signed;
}

/** Groups the integer part of a decimal string with thousands separators for display. */
export function formatDisplay(raw: string): string {
  if (!raw) return "0";
  const negative = raw.startsWith("-");
  const body = negative ? raw.slice(1) : raw;
  const dot = body.indexOf(".");
  const intPart = dot === -1 ? body : body.slice(0, dot);
  const fracPart = dot === -1 ? "" : body.slice(dot + 1);
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const result = dot === -1 ? grouped : `${grouped}.${fracPart}`;
  return (negative && result !== "0" ? "-" : "") + result;
}

function align(value: ScaledValue, scale: number): bigint {
  const factor = 10n ** BigInt(Math.max(0, scale - value.scale));
  return value.value * factor;
}

export function calcAdd(a: string, b: string): string {
  const x = parseDecimal(a);
  const y = parseDecimal(b);
  const scale = Math.max(x.scale, y.scale);
  const sum = align(x, scale) + align(y, scale);
  return formatScaled(sum, scale);
}

export function calcSub(a: string, b: string): string {
  const x = parseDecimal(a);
  const y = parseDecimal(b);
  const scale = Math.max(x.scale, y.scale);
  const diff = align(x, scale) - align(y, scale);
  return formatScaled(diff, scale);
}

export function calcMul(a: string, b: string): string {
  const x = parseDecimal(a);
  const y = parseDecimal(b);
  return formatScaled(x.value * y.value, x.scale + y.scale);
}

export function calcDiv(a: string, b: string): string | null {
  const x = parseDecimal(a);
  const y = parseDecimal(b);
  if (y.value === 0n) return null;
  const scale = Math.max(x.scale, y.scale) + 4;
  const numerator = x.value * 10n ** BigInt(y.scale);
  const denominator = y.value * 10n ** BigInt(x.scale);
  const scaledValue = numerator * 10n ** BigInt(scale);
  const quotient = scaledValue / denominator;
  const remainder = scaledValue % denominator;
  const rounded = remainder === 0n ? quotient : remainder * 2n >= denominator ? quotient + 1n : quotient;
  return formatScaled(rounded, scale);
}

export function calcEvaluate(
  a: string,
  op: CalcOp,
  b: string,
): { ok: true; result: string } | { ok: false; error: string } {
  try {
    const left = parseDecimal(a);
    const right = parseDecimal(b);
    let result: string;
    if (op === "add") result = calcAdd(a, b);
    else if (op === "sub") result = calcSub(a, b);
    else if (op === "mul") result = calcMul(a, b);
    else {
      const quotient = calcDiv(a, b);
      if (quotient === null) return { ok: false, error: "صفر" };
      result = quotient;
    }
    return { ok: true, result };
  } catch {
    return { ok: false, error: "نامعتبر" };
  }
}

/**
 * Flick-to-hide decision. A release that is clearly horizontal, fast and near
 * the target screen edge counts as a flick-to-hide gesture.
 */
export function shouldHideOnRelease(input: {
  x: number;
  y: number;
  width: number;
  height: number;
  vx: number;
  vy: number;
  viewportWidth: number;
}): boolean {
  const { x, width, height, vx, vy, viewportWidth } = input;
  if (Math.abs(vx) < FLICK_VELOCITY_MIN) return false;
  const edgeX = vx < 0 ? x <= FLICK_EDGE_MARGIN : x >= viewportWidth - width - FLICK_EDGE_MARGIN;
  if (!edgeX) return false;
  // A vertical drag should not trigger a horizontal hide.
  return Math.abs(vy) < Math.abs(vx) * 1.5;
}

const SNAP_EDGE_MARGIN = 32;

export interface ReleaseResult {
  edge: "left" | "right" | null;
  position: { x: number; y: number };
  hide: boolean;
}

/**
 * Final dock decision on pointer release. A fast horizontal flick near an edge
 * hides into a tab; a gentle release near an edge docks the open panel; any
 * other release stays free-floating. Symmetric for both sides and preserves the
 * vertical position where the user dropped the widget.
 */
export function resolveRelease(input: {
  x: number;
  y: number;
  width: number;
  height: number;
  vx: number;
  vy: number;
  viewportWidth: number;
  viewportHeight: number;
}): ReleaseResult {
  const { x, y, width, height, vx, vy, viewportWidth, viewportHeight } = input;
  const maxX = Math.max(0, viewportWidth - width);
  const maxY = Math.max(0, viewportHeight - height);
  const clampX = (value: number) => Math.min(Math.max(value, 0), maxX);
  const clampY = (value: number) => Math.min(Math.max(value, 0), maxY);

  const hide = shouldHideOnRelease({ x, y, width, height, vx, vy, viewportWidth });
  const flicking = Math.abs(vx) >= FLICK_VELOCITY_MIN;
  const centerX = x + width / 2;
  const goingLeft = flicking ? vx < 0 : centerX < viewportWidth / 2;
  const edge: "left" | "right" = goingLeft ? "left" : "right";
  const nearEdge = x <= SNAP_EDGE_MARGIN || x >= maxX - SNAP_EDGE_MARGIN;

  if (hide || nearEdge) {
    return {
      edge,
      position: { x: goingLeft ? 0 : maxX, y: clampY(y) },
      hide,
    };
  }
  return { edge: null, position: { x: clampX(x), y: clampY(y) }, hide: false };
}

export interface FloatingCalculatorState {
  open: boolean;
  edge: "left" | "right" | null;
  position: { x: number; y: number } | null;
}

const STORAGE_KEY = "myfin:floating-calculator";

export function saveFloatingCalculatorState(state: FloatingCalculatorState): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    /* storage unavailable — keep in-memory state */
  }
}

export function loadFloatingCalculatorState(): FloatingCalculatorState | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<FloatingCalculatorState>;
    const open = parsed.open !== false;
    const edge = parsed.edge === "left" || parsed.edge === "right" ? parsed.edge : null;
    const position =
      parsed.position && typeof parsed.position.x === "number" && typeof parsed.position.y === "number"
        ? { x: parsed.position.x, y: parsed.position.y }
        : null;
    return { open, edge, position };
  } catch {
    return null;
  }
}

export function clearFloatingCalculatorState(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

/** Clamps a position into the current viewport so the widget never overflows. */
export function clampPosition(
  position: { x: number; y: number } | null,
  edge: "left" | "right" | null,
  width: number,
  height: number,
  viewportWidth: number,
  viewportHeight: number,
): { x: number; y: number } | null {
  if (!position) return null;
  const next = { x: position.x, y: Math.min(Math.max(position.y, 0), Math.max(0, viewportHeight - height)) };
  if (edge === "left") next.x = 0;
  if (edge === "right") next.x = Math.max(0, viewportWidth - width);
  next.x = Math.min(next.x, Math.max(0, viewportWidth - width));
  next.y = Math.min(next.y, Math.max(0, viewportHeight - height));
  return next;
}
