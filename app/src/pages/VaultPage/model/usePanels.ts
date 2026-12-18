import { useCallback, useEffect, useState } from "react";
import { clamp, isNumber, readPref, writePref } from "./localPrefs";

export type PanelSide = "left" | "right";

export const PANEL_LIMITS = {
  left: { min: 200, max: 520, fallback: 280 },
  right: { min: 260, max: 560, fallback: 340 }
} as const;

type StoredPanels = {
  leftWidth: number;
  rightWidth: number;
  leftCollapsed: boolean;
  rightCollapsed: boolean;
};

function isStoredPanels(value: unknown): value is StoredPanels {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    isNumber(record.leftWidth) &&
    isNumber(record.rightWidth) &&
    typeof record.leftCollapsed === "boolean" &&
    typeof record.rightCollapsed === "boolean"
  );
}

const STORAGE_KEY = "arcane-ledger:vault:panels";

/** Sidebar sizes and collapsed state, remembered per browser. */
export function usePanels() {
  const [state, setState] = useState<StoredPanels>(() => {
    const stored = readPref<StoredPanels>(
      STORAGE_KEY,
      {
        leftWidth: PANEL_LIMITS.left.fallback,
        rightWidth: PANEL_LIMITS.right.fallback,
        leftCollapsed: false,
        rightCollapsed: false
      },
      isStoredPanels
    );

    return {
      ...stored,
      leftWidth: clamp(stored.leftWidth, PANEL_LIMITS.left.min, PANEL_LIMITS.left.max),
      rightWidth: clamp(stored.rightWidth, PANEL_LIMITS.right.min, PANEL_LIMITS.right.max)
    };
  });
  /** Slide-over drawers on narrow screens; separate from the remembered desktop state. */
  const [drawer, setDrawer] = useState<PanelSide | null>(null);

  useEffect(() => {
    writePref(STORAGE_KEY, state);
  }, [state]);

  const setWidth = useCallback((side: PanelSide, width: number) => {
    const limits = PANEL_LIMITS[side];
    const value = clamp(Math.round(width), limits.min, limits.max);
    setState((current) =>
      side === "left" ? { ...current, leftWidth: value } : { ...current, rightWidth: value }
    );
  }, []);

  const setCollapsed = useCallback((side: PanelSide, collapsed: boolean) => {
    setState((current) =>
      side === "left"
        ? { ...current, leftCollapsed: collapsed }
        : { ...current, rightCollapsed: collapsed }
    );
  }, []);

  return { ...state, drawer, setDrawer, setWidth, setCollapsed };
}

export type PanelsApi = ReturnType<typeof usePanels>;
