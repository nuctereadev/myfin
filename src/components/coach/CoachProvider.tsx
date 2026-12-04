"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, MousePointerClick, X } from "lucide-react";
import {
  buildSpotlightClip,
  centerTip,
  markCoachSeen,
  placeTip,
  type CoachRect,
} from "@/lib/coach";

export interface CoachStep {
  /** CSS selector of the element to spotlight. */
  target: string;
  title: string;
  description: string;
  /** Require the user to actually click the target before advancing. */
  waitForClick?: boolean;
}

export interface CoachTour {
  id: string;
  steps: CoachStep[];
}

interface CoachContextValue {
  startTour: (tour: CoachTour) => void;
  stopTour: () => void;
  isActive: boolean;
}

const CoachContext = createContext<CoachContextValue | null>(null);

export function useCoach(): CoachContextValue {
  const ctx = useContext(CoachContext);
  if (!ctx) throw new Error("useCoach must be used inside CoachProvider");
  return ctx;
}

const PAD = 8;
const TIP_WIDTH = 360;

export function CoachProvider({ children }: { children: ReactNode }) {
  const [tour, setTour] = useState<CoachTour | null>(null);

  const startTour = useCallback((next: CoachTour) => setTour(next), []);
  const stopTour = useCallback(() => setTour(null), []);

  const value = useMemo<CoachContextValue>(
    () => ({ startTour, stopTour, isActive: tour !== null }),
    [startTour, stopTour, tour],
  );

  return (
    <CoachContext.Provider value={value}>
      {children}
      {tour && tour.steps.length > 0 ? (
        <CoachOverlay key={tour.id} tour={tour} onDone={stopTour} />
      ) : null}
    </CoachContext.Provider>
  );
}

function CoachOverlay({ tour, onDone }: { tour: CoachTour; onDone: () => void }) {
  const [index, setIndex] = useState(0);
  const [closing, setClosing] = useState(false);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [viewport, setViewport] = useState({ w: 0, h: 0 });
  const [tipH, setTipH] = useState(170);
  const tipRef = useRef<HTMLDivElement | null>(null);

  const step = tour.steps[index]!;
  const isLast = index === tour.steps.length - 1;

  // Track the target every frame so the spotlight follows scroll/layout and
  // picks up elements that appear after a click (e.g. the panel after the tab).
  useEffect(() => {
    let raf = 0;
    const measure = () => {
      const el = document.querySelector<HTMLElement>(step.target);
      if (el) {
        const r = el.getBoundingClientRect();
        setRect((prev) =>
          prev &&
          Math.abs(prev.left - r.left) < 0.5 &&
          Math.abs(prev.top - r.top) < 0.5 &&
          Math.abs(prev.width - r.width) < 0.5 &&
          Math.abs(prev.height - r.height) < 0.5
            ? prev
            : r,
        );
      } else {
        setRect(null);
      }
      setViewport((prev) =>
        prev.w === window.innerWidth && prev.h === window.innerHeight
          ? prev
          : { w: window.innerWidth, h: window.innerHeight },
      );
      raf = requestAnimationFrame(measure);
    };
    measure();
    return () => cancelAnimationFrame(raf);
  }, [step.target]);

  // Lock page scroll for the duration of the tour.
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  const finish = useCallback(() => {
    markCoachSeen(tour.id);
    setClosing(true);
  }, [tour.id]);

  const next = useCallback(() => {
    if (index < tour.steps.length - 1) {
      setIndex(index + 1);
    } else {
      finish();
    }
  }, [index, tour.steps.length, finish]);

  // Observe (don't block) clicks on the target for action steps.
  useEffect(() => {
    if (!step.waitForClick || !rect) return;
    const onClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest(step.target)) next();
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [step, rect, next]);

  // Escape always dismisses.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") finish();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [finish]);

  // Play the exit animation, then unmount.
  useEffect(() => {
    if (!closing) return;
    const timer = window.setTimeout(onDone, 240);
    return () => window.clearTimeout(timer);
  }, [closing, onDone]);

  // Measure the real tooltip height for correct above/below placement.
  useEffect(() => {
    const el = tipRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setTipH((prev) => (Math.abs(prev - r.height) < 0.5 ? prev : r.height));
  }, [index, viewport.w, step]);

  const hole: CoachRect | null = rect
    ? {
        x: rect.left - PAD,
        y: rect.top - PAD,
        w: rect.width + PAD * 2,
        h: rect.height + PAD * 2,
      }
    : null;

  const radius = rect && rect.height < 100 ? 11 : 16;
  const clip = hole
    ? buildSpotlightClip(viewport.w, viewport.h, hole, radius)
    : undefined;
  const tipW = Math.min(TIP_WIDTH, Math.max(240, viewport.w - 24));
  const tipPos = hole
    ? placeTip(hole, viewport.w, viewport.h, tipW, tipH)
    : centerTip(viewport.w, viewport.h, tipW, tipH);
  // A click-to-advance step is only actionable while the target is measurable.
  const actionable = step.waitForClick && hole !== null;

  return createPortal(
    <div className={`coach${closing ? " coach-closing" : ""}`}>
      <div
        className="coach-scrim"
        style={clip ? { clipPath: clip } : undefined}
      />
      {hole ? (
        <div
          className="coach-ring"
          style={{
            left: hole.x,
            top: hole.y,
            width: hole.w,
            height: hole.h,
            borderRadius: radius,
          }}
        />
      ) : null}

      <div
        key={index}
        ref={tipRef}
        className="coach-tip"
        style={{ left: tipPos.left, top: tipPos.top, width: tipW }}
      >
        <div className="coach-tip-head">
          <span className="coach-tip-step">
            {index + 1} از {tour.steps.length}
          </span>
          <button type="button" className="coach-tip-skip" onClick={finish}>
            رد کردن
            <X size={14} />
          </button>
        </div>
        <h3>{step.title}</h3>
        <p>{step.description}</p>
        <div className="coach-tip-foot">
          {actionable ? (
            <span className="coach-tip-wait">
              <MousePointerClick size={16} />
              روی آن بزنید
            </span>
          ) : (
            <button type="button" className="coach-tip-next" onClick={next}>
              {isLast ? "پایان" : "بعدی"}
              <ArrowLeft size={15} />
            </button>
          )}
          <div className="coach-dots" aria-hidden="true">
            {tour.steps.map((_, i) => (
              <i key={i} className={i === index ? "on" : undefined} />
            ))}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
