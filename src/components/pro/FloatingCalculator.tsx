"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Calculator, Delete, Divide, Equal, Minus, Plus, X } from "lucide-react";
import {
  calcEvaluate,
  clampPosition,
  formatDisplay,
  resolveRelease,
  type CalcOp,
} from "@/lib/calculator";

interface FloatingCalculatorProps {
  open: boolean;
  edge: "left" | "right" | null;
  position: { x: number; y: number } | null;
  onClose: (edge: "left" | "right", position: { x: number; y: number }) => void;
  onRestore: () => void;
  onPositionChange: (position: { x: number; y: number }) => void;
  onEdgeChange: (edge: "left" | "right" | null) => void;
}

const WIDTH = 304;
const HEIGHT = 352;
const TAB_HEIGHT = 72;
// Compact dimensions for phones so the calculator doesn't dominate the screen.
const MOBILE_WIDTH = 248;
const MOBILE_HEIGHT = 336;

function panelDims(viewport: { width: number; height: number }) {
  const mobile = viewport.width < 560;
  return {
    width: Math.min(mobile ? MOBILE_WIDTH : WIDTH, viewport.width - 16),
    height: Math.min(mobile ? MOBILE_HEIGHT : HEIGHT, viewport.height - 16),
  };
}

const OP_LABELS: Record<CalcOp, string> = {
  add: "+",
  sub: "-",
  mul: "×",
  div: "÷",
};

const HINT_KEY = "myfin:calculator-hint-seen";

export function FloatingCalculator({
  open,
  edge,
  position,
  onClose,
  onRestore,
  onPositionChange,
  onEdgeChange,
}: FloatingCalculatorProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    startClientX: number;
    startClientY: number;
    base: { x: number; y: number };
    last: { x: number; y: number };
    startTime: number;
  } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [closing, setClosing] = useState(false);
  // Constant initial value so the first render matches the server (no window
  // access during SSR); the real size is measured in the effect below.
  const [viewport, setViewport] = useState({ width: 390, height: 800 });
  const [pos, setPos] = useState<{ x: number; y: number } | null>(position);

  const [display, setDisplay] = useState("0");
  const [previous, setPrevious] = useState<string | null>(null);
  const [op, setOp] = useState<CalcOp | null>(null);
  const [overwrite, setOverwrite] = useState(true);
  const [showHint, setShowHint] = useState(false);

  const dismissHint = useCallback(() => {
    setShowHint(false);
    try {
      window.localStorage.setItem(HINT_KEY, "1");
    } catch {
      /* storage unavailable */
    }
  }, []);

  useEffect(() => {
    try {
      if (!window.localStorage.getItem(HINT_KEY)) setShowHint(true);
    } catch {
      /* storage unavailable */
    }
  }, []);

  useEffect(() => {
    if (!showHint) return;
    const timer = window.setTimeout(dismissHint, 9000);
    return () => window.clearTimeout(timer);
  }, [showHint, dismissHint]);

  useEffect(() => {
    function onResize() {
      setViewport({ width: window.innerWidth, height: window.innerHeight });
    }
    onResize();
    window.addEventListener("resize", onResize);
    window.addEventListener("orientationchange", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("orientationchange", onResize);
    };
  }, []);

  // When the panel opens (or its dock side changes), reset to the authoritative
  // position so it always appears where the tab / stored state says it should.
  useEffect(() => {
    if (!open) return;
    setPos(() => {
      const base = position ?? { x: 0, y: 90 };
      const { width, height } = panelDims(viewport);
      const clamped = clampPosition(base, edge, width, height, viewport.width, viewport.height);
      return clamped ?? base;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, edge]);

  const updatePosition = useCallback(
    (next: { x: number; y: number }) => {
      setPos(next);
      onPositionChange(next);
    },
    [onPositionChange],
  );

  function beginDrag(event: React.PointerEvent<HTMLDivElement>) {
    dismissHint();
    if ((event.target as HTMLElement).closest("button")) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const base =
      pos ??
      position ?? {
        x: Math.max(8, Math.round((viewport.width - panelDims(viewport).width) / 2)),
        y: 90,
      };
    // Capture the pointer so a fast drag that leaves the panel still delivers
    // move/up events — otherwise the widget "sticks" mid-drag.
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragging(true);
    dragRef.current = {
      startClientX: event.clientX,
      startClientY: event.clientY,
      base,
      last: base,
      startTime: performance.now(),
    };
  }

  function onPointerMove(event: React.PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag) return;
    const next = {
      x: event.clientX - (drag.startClientX - drag.base.x),
      y: event.clientY - (drag.startClientY - drag.base.y),
    };
    drag.last = next;
    setPos(next);
    onPositionChange(next);
  }

  function endDrag(event: React.PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    setDragging(false);
    dragRef.current = null;
    if (!drag) return;
    const next = drag.last;
    const rect = panelRef.current?.getBoundingClientRect();
    const { width, height } = panelDims(viewport);
    const dragWidth = rect?.width ?? width;
    const dragHeight = rect?.height ?? height;
    const elapsed = Math.max(1, performance.now() - drag.startTime);
    const result = resolveRelease({
      x: next.x,
      y: next.y,
      width: dragWidth,
      height: dragHeight,
      vx: (event.clientX - drag.startClientX) / elapsed,
      vy: (event.clientY - drag.startClientY) / elapsed,
      viewportWidth: viewport.width,
      viewportHeight: viewport.height,
    });

    updatePosition(result.position);
    onEdgeChange(result.edge);

    if (result.hide) {
      setClosing(true);
      window.setTimeout(() => {
        setClosing(false);
        onClose(result.edge as "left" | "right", result.position);
      }, 180);
    }
  }

  function closeNow() {
    const current = pos ?? position ?? { x: 0, y: 90 };
    const rect = panelRef.current?.getBoundingClientRect();
    const { width, height } = panelDims(viewport);
    const panelWidth = rect?.width ?? width;
    const panelHeight = rect?.height ?? height;
    const maxX = Math.max(0, viewport.width - panelWidth);
    const maxY = Math.max(0, viewport.height - panelHeight);
    const centerX = current.x + panelWidth / 2;
    const targetEdge: "left" | "right" = centerX < viewport.width / 2 ? "left" : "right";
    const docked = {
      x: targetEdge === "left" ? 0 : maxX,
      y: Math.min(Math.max(current.y, 0), maxY),
    };
    setClosing(true);
    window.setTimeout(() => {
      setClosing(false);
      onClose(targetEdge, docked);
    }, 180);
  }

  function inputDigit(digit: string) {
    if (overwrite) {
      setDisplay(digit === "." ? "0." : digit);
      setOverwrite(false);
      return;
    }
    if (digit === "." && display.includes(".")) return;
    if (display.replace(/[-.]/g, "").length >= 12) return;
    setDisplay(display === "0" && digit !== "." ? digit : display === "0" ? "0" + digit : display + digit);
  }

  function inputDot() {
    if (overwrite) {
      setDisplay("0.");
      setOverwrite(false);
      return;
    }
    if (display.includes(".")) return;
    setDisplay(display + ".");
  }

  function deleteEntry() {
    if (overwrite) return;
    if (display.includes(".")) {
      const trimmed = display.replace(/\.$/, "");
      setDisplay(trimmed.endsWith(".") ? trimmed.slice(0, -1) || "0" : trimmed);
      return;
    }
    const next = display.replace(/[-.]/g, "");
    if (next.length <= 1) {
      setDisplay("0");
      return;
    }
    setDisplay(next.slice(0, -1));
  }

  function applyOp(next: CalcOp) {
    if (op && previous !== null && !overwrite) {
      const result = calcEvaluate(previous, op, display);
      if (result.ok) {
        setDisplay(result.result);
        setPrevious(null);
        setOp(null);
        setOverwrite(true);
        return;
      }
    }
    setPrevious(display);
    setOp(next);
    setOverwrite(true);
  }

  function equals() {
    if (op && previous !== null) {
      const result = calcEvaluate(previous, op, display);
      if (result.ok) {
        setDisplay(result.result);
        setPrevious(null);
        setOp(null);
        setOverwrite(true);
      }
    }
  }

  if (!open) {
    const tabEdge = edge === "right" ? "right" : "left";
    const panelHeight = panelDims(viewport).height;
    const anchorY = position ? position.y + panelHeight / 2 : viewport.height / 2;
    const tabY = Math.min(
      Math.max(anchorY - TAB_HEIGHT / 2, 8),
      Math.max(8, viewport.height - TAB_HEIGHT - 8),
    );
    return (
      <>
        <button
          type="button"
          className={`fc-tab fc-tab-${tabEdge}${showHint ? " fc-tab-hint" : ""}`}
          style={{ top: tabY }}
          aria-label="بازکردن محاسبه‌گر"
          title="محاسبه‌گر"
          onClick={() => {
            dismissHint();
            onRestore();
          }}
        >
          <Calculator size={14} />
        </button>
        {showHint ? (
          <div
            className={`fc-hint fc-hint-${tabEdge}`}
            style={{ top: Math.min(Math.max(tabY - 8, 8), Math.max(8, viewport.height - 116)) }}
            role="status"
          >
            <span>برای باز کردن محاسبه‌گر، روی این دکمه بزنید</span>
            <button
              type="button"
              className="fc-hint-close"
              aria-label="بستن راهنما"
              onClick={dismissHint}
            >
              <X size={12} />
            </button>
          </div>
        ) : null}
      </>
    );
  }

  const width = panelDims(viewport).width;

  return (
    <div
      ref={panelRef}
      className={`fc-panel${dragging ? " dragging" : ""}${closing ? " fc-closing" : ""}`}
      style={{ left: pos?.x ?? 0, top: pos?.y ?? 0, width }}
      onPointerDown={beginDrag}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={() => {
        setDragging(false);
        dragRef.current = null;
      }}
    >
      <div className="fc-head">
        <div className="fc-grab" aria-hidden="true" />
        <button
          type="button"
          className="fc-close"
          aria-label="بستن محاسبه‌گر"
          onClick={closeNow}
        >
          <X size={14} />
        </button>
      </div>
      <div className="fc-display">
        <div className="fc-value">{formatDisplay(display)}</div>
        <div className="fc-sub">{previous !== null && op ? `${formatDisplay(previous)} ${OP_LABELS[op]}` : " "}</div>
      </div>
      <div className="fc-grid">
        <button type="button" className="fc-key fc-fn" onClick={() => { setDisplay("0"); setPrevious(null); setOp(null); setOverwrite(true); }}>C</button>
        <button type="button" className="fc-key fc-fn" onClick={deleteEntry}><Delete size={15} /></button>
        <button type="button" className={`fc-key${op === "div" ? " active" : ""}`} onClick={() => applyOp("div")}><Divide size={15} /></button>
        <button type="button" className={`fc-key${op === "mul" ? " active" : ""}`} onClick={() => applyOp("mul")}>×</button>
        <button type="button" className="fc-key" onClick={() => inputDigit("7")}>7</button>
        <button type="button" className="fc-key" onClick={() => inputDigit("8")}>8</button>
        <button type="button" className="fc-key" onClick={() => inputDigit("9")}>9</button>
        <button type="button" className={`fc-key${op === "sub" ? " active" : ""}`} onClick={() => applyOp("sub")}><Minus size={15} /></button>
        <button type="button" className="fc-key" onClick={() => inputDigit("4")}>4</button>
        <button type="button" className="fc-key" onClick={() => inputDigit("5")}>5</button>
        <button type="button" className="fc-key" onClick={() => inputDigit("6")}>6</button>
        <button type="button" className={`fc-key${op === "add" ? " active" : ""}`} onClick={() => applyOp("add")}><Plus size={15} /></button>
        <button type="button" className="fc-key" onClick={() => inputDigit("1")}>1</button>
        <button type="button" className="fc-key" onClick={() => inputDigit("2")}>2</button>
        <button type="button" className="fc-key" onClick={() => inputDigit("3")}>3</button>
        <button type="button" className="fc-key fc-eq" onClick={equals}><Equal size={15} /></button>
        <button type="button" className="fc-key fc-zero" onClick={() => inputDigit("0")}>0</button>
        <button type="button" className="fc-key" onClick={inputDot}>.</button>
      </div>
      {showHint ? (
        <div className="fc-hint fc-hint-panel" role="status">
          <span>محاسبه‌گر شناور: بکشید تا جابه‌جا شود، به لبه بکشید تا جمع شود</span>
          <button
            type="button"
            className="fc-hint-close"
            aria-label="بستن راهنما"
            onClick={dismissHint}
          >
            <X size={12} />
          </button>
        </div>
      ) : null}
    </div>
  );
}
