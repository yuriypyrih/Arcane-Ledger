import { useRef, type KeyboardEvent, type PointerEvent } from "react";
import { PANEL_LIMITS, type PanelSide } from "../model/usePanels";
import styles from "./PanelResizer.module.css";

type PanelResizerProps = {
  side: PanelSide;
  width: number;
  onResize: (width: number) => void;
};

/** A keyboard-accessible drag handle between a side panel and the workspace. */
function PanelResizer({ side, width, onResize }: PanelResizerProps) {
  const dragRef = useRef<{ startX: number; startWidth: number } | null>(null);
  const limits = PANEL_LIMITS[side];
  const direction = side === "left" ? 1 : -1;

  function handlePointerDown(event: PointerEvent<HTMLDivElement>) {
    dragRef.current = { startX: event.clientX, startWidth: width };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag) return;
    onResize(drag.startWidth + (event.clientX - drag.startX) * direction);
  }

  function handlePointerUp(event: PointerEvent<HTMLDivElement>) {
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const step = event.shiftKey ? 48 : 16;

    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      const delta = (event.key === "ArrowRight" ? step : -step) * direction;
      onResize(width + delta);
    } else if (event.key === "Home") {
      event.preventDefault();
      onResize(limits.min);
    } else if (event.key === "End") {
      event.preventDefault();
      onResize(limits.max);
    } else if (event.key === "Enter") {
      event.preventDefault();
      onResize(limits.fallback);
    }
  }

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={`Resize ${side} panel. Arrow keys adjust, Enter resets.`}
      aria-valuemin={limits.min}
      aria-valuemax={limits.max}
      aria-valuenow={width}
      tabIndex={0}
      className={styles.handle}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onKeyDown={handleKeyDown}
      onDoubleClick={() => onResize(limits.fallback)}
    />
  );
}

export default PanelResizer;
