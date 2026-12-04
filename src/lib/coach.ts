// Coach-mark onboarding — pure geometry + persistence helpers.
// Kept DOM-free (except guarded localStorage access) so the geometry is unit
// testable in the `node` vitest environment.

export interface CoachRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

function getStore(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function coachSeenKey(id: string): string {
  return `myfin:coach:${id}`;
}

/** True when the tour was already completed/skipped (or storage is blocked). */
export function hasSeenCoach(id: string): boolean {
  const store = getStore();
  if (!store) return true;
  return store.getItem(coachSeenKey(id)) === "1";
}

export function markCoachSeen(id: string): void {
  getStore()?.setItem(coachSeenKey(id), "1");
}

/** SVG path for a rounded rectangle (used for the spotlight cutout). */
export function roundedRectPath(
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): string {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  return [
    `M${x + rr},${y}`,
    `L${x + w - rr},${y}`,
    `Q${x + w},${y} ${x + w},${y + rr}`,
    `L${x + w},${y + h - rr}`,
    `Q${x + w},${y + h} ${x + w - rr},${y + h}`,
    `L${x + rr},${y + h}`,
    `Q${x},${y + h} ${x},${y + h - rr}`,
    `L${x},${y + rr}`,
    `Q${x},${y} ${x + rr},${y}`,
    "Z",
  ].join(" ");
}

/**
 * `clip-path` value that dims/blurs the whole viewport while leaving a rounded
 * hole over `hole`. `evenodd` makes the inner rectangle a real cutout.
 */
export function buildSpotlightClip(
  viewW: number,
  viewH: number,
  hole: CoachRect,
  radius: number,
): string {
  const outer = `M0,0 L${viewW},0 L${viewW},${viewH} L0,${viewH} Z`;
  return `path(evenodd, "${outer} ${roundedRectPath(hole.x, hole.y, hole.w, hole.h, radius)}")`;
}

export interface TipPlacement {
  left: number;
  top: number;
}

const TIP_MARGIN = 12;
const TIP_GAP = 14;

/** Position the tooltip below the target when it fits, otherwise above. */
export function placeTip(
  hole: CoachRect,
  viewW: number,
  viewH: number,
  tipW: number,
  tipH: number,
): TipPlacement {
  const left = Math.min(
    Math.max(hole.x + hole.w / 2 - tipW / 2, TIP_MARGIN),
    Math.max(TIP_MARGIN, viewW - tipW - TIP_MARGIN),
  );
  const below = hole.y + hole.h + TIP_GAP;
  const above = hole.y - TIP_GAP - tipH;
  const top =
    below + tipH <= viewH - TIP_MARGIN
      ? below
      : above >= TIP_MARGIN
        ? above
        : Math.max(TIP_MARGIN, viewH - tipH - TIP_MARGIN);
  return { left, top };
}

/** Center the tooltip when no target is currently measurable. */
export function centerTip(
  viewW: number,
  viewH: number,
  tipW: number,
  tipH: number,
): TipPlacement {
  return {
    left: Math.max(TIP_MARGIN, (viewW - tipW) / 2),
    top: Math.max(TIP_MARGIN, (viewH - tipH) / 2),
  };
}
