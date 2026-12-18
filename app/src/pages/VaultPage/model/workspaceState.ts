export type VaultTab = { key: string; kind: "page"; pageId: string } | { key: "graph"; kind: "graph" };

export type WorkspaceState = {
  tabs: VaultTab[];
  active: string | null;
  /** Tab shown in the second pane, when the workspace is split. */
  split: string | null;
  /** Pane that last had focus; the right sidebar follows it. */
  focusedPane: "primary" | "secondary";
};

export type WorkspaceAction =
  | { type: "open"; tab: VaultTab; side?: boolean }
  | { type: "close"; key: string }
  | { type: "activate"; key: string }
  | { type: "move"; from: number; to: number }
  | { type: "setSplit"; key: string | null }
  | { type: "focusPane"; pane: "primary" | "secondary" }
  | { type: "closeMissingPage"; pageId: string }
  | { type: "restore"; state: WorkspaceState };

export const emptyWorkspace: WorkspaceState = {
  tabs: [],
  active: null,
  split: null,
  focusedPane: "primary"
};

export const GRAPH_TAB: VaultTab = { key: "graph", kind: "graph" };

export function pageTab(pageId: string): VaultTab {
  return { key: pageId, kind: "page", pageId };
}

function neighbor(tabs: VaultTab[], index: number): string | null {
  return (tabs[index] ?? tabs[index - 1])?.key ?? null;
}

export function workspaceReducer(state: WorkspaceState, action: WorkspaceAction): WorkspaceState {
  switch (action.type) {
    case "open": {
      const tabs = state.tabs.some((tab) => tab.key === action.tab.key)
        ? state.tabs
        : [...state.tabs, action.tab];

      if (action.side) {
        const active = state.active ?? action.tab.key;
        return {
          ...state,
          tabs,
          active,
          split: action.tab.key === active ? null : action.tab.key,
          focusedPane: action.tab.key === active ? "primary" : "secondary"
        };
      }

      if (state.split !== null && state.focusedPane === "secondary") {
        return { ...state, tabs, split: action.tab.key };
      }

      return { ...state, tabs, active: action.tab.key, focusedPane: "primary" };
    }
    case "close": {
      const index = state.tabs.findIndex((tab) => tab.key === action.key);
      if (index === -1) return state;
      const tabs = state.tabs.filter((tab) => tab.key !== action.key);
      const split = state.split === action.key ? null : state.split;
      let active = state.active;

      if (state.active === action.key) {
        active = neighbor(tabs, index);
      }

      if (split !== null && split === active) {
        active = tabs.find((tab) => tab.key !== split)?.key ?? null;
      }

      return {
        ...state,
        tabs,
        active,
        split: active === null ? null : split,
        focusedPane: split === null ? "primary" : state.focusedPane
      };
    }
    case "activate": {
      if (!state.tabs.some((tab) => tab.key === action.key)) return state;

      if (state.split === action.key) {
        // Selecting the tab shown on the side swaps the panes.
        return { ...state, active: action.key, split: state.active, focusedPane: "primary" };
      }

      return { ...state, active: action.key, focusedPane: "primary" };
    }
    case "move": {
      const tabs = [...state.tabs];
      const [moved] = tabs.splice(action.from, 1);
      if (!moved) return state;
      tabs.splice(action.to, 0, moved);
      return { ...state, tabs };
    }
    case "setSplit": {
      if (action.key === null) return { ...state, split: null, focusedPane: "primary" };
      if (!state.tabs.some((tab) => tab.key === action.key) || action.key === state.active) return state;
      return { ...state, split: action.key, focusedPane: "secondary" };
    }
    case "focusPane":
      return state.split === null && action.pane === "secondary"
        ? state
        : { ...state, focusedPane: action.pane };
    case "closeMissingPage":
      return workspaceReducer(state, { type: "close", key: action.pageId });
    case "restore":
      return action.state;
  }
}

export function sanitizeWorkspace(value: unknown): WorkspaceState | null {
  if (typeof value !== "object" || value === null) return null;
  const record = value as Record<string, unknown>;
  const keys = Array.isArray(record.tabs)
    ? record.tabs.filter((key): key is string => typeof key === "string").slice(0, 20)
    : [];
  const tabs: VaultTab[] = [];

  for (const key of keys) {
    if (key === "graph") tabs.push(GRAPH_TAB);
    else if (/^[a-f0-9]{24}$/.test(key)) tabs.push(pageTab(key));
  }

  const active = typeof record.active === "string" && tabs.some((tab) => tab.key === record.active)
    ? record.active
    : (tabs[0]?.key ?? null);
  const split = typeof record.split === "string" && record.split !== active && tabs.some((tab) => tab.key === record.split)
    ? record.split
    : null;

  return { tabs, active, split, focusedPane: "primary" };
}
