import {
  ArrowLeft,
  CalendarCheck,
  Keyboard,
  Moon,
  Network,
  PanelLeft,
  PanelRight,
  Search
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import clsx from "clsx";
import { getCampaign } from "../../api/campaigns";
import ToastHost from "../../components/ToastViewport";
import { useMediaQuery } from "../../lib/useMediaQuery";
import { MEDIA_QUERIES } from "../../styles/breakpoints";
import {
  applyThemeModePreferenceToDocument,
  PREFERENCES_CHANGED_EVENT
} from "../../storage/preferences";
import { useAppSelector } from "../../store";
import CommandPalette from "./components/CommandPalette";
import Explorer from "./components/Explorer";
import HistoryDrawer from "./components/HistoryDrawer";
import PanelResizer from "./components/PanelResizer";
import ShortcutsDialog from "./components/ShortcutsDialog";
import Workspace from "./components/Workspace";
import { useVaultCommands } from "./model/commands";
import { VaultProvider, useVault } from "./model/VaultContext";
import { useDocumentsVersion } from "./model/useDocument";
import Sidebar from "./sidebar/Sidebar";
import controls from "./vaultControls.module.css";
import styles from "./VaultPage.module.css";

function VaultShell({ campaignId }: { campaignId: string }) {
  const vault = useVault();
  const { docs, panels, palette, setPalette, shortcutsOpen, setShortcutsOpen, historyPageId, setHistoryPageId } = vault;
  const commands = useVaultCommands();
  const narrow = useMediaQuery(MEDIA_QUERIES.mdDown);
  const [campaignName, setCampaignName] = useState<string | null>(null);
  const drawerRef = useRef<HTMLElement>(null);
  useDocumentsVersion();

  useEffect(() => {
    let cancelled = false;
    getCampaign(campaignId, { suppressFailureToast: true })
      .then((result) => {
        if (!cancelled) setCampaignName(result.campaign.name);
      })
      .catch(() => {
        // The header still works without the campaign name.
      });
    return () => {
      cancelled = true;
    };
  }, [campaignId]);

  useEffect(() => {
    const previous = document.title;
    document.title = campaignName ? `GM Vault - ${campaignName}` : "GM Vault";
    return () => {
      document.title = previous;
    };
  }, [campaignName]);

  // This page lives outside the app shell, so it applies theme changes itself.
  useEffect(() => {
    const apply = () => applyThemeModePreferenceToDocument();
    window.addEventListener(PREFERENCES_CHANGED_EVENT, apply);
    return () => window.removeEventListener(PREFERENCES_CHANGED_EVENT, apply);
  }, []);

  // Save typed text when the page is hidden or closed, and warn if something is still unsaved.
  useEffect(() => {
    function flush() {
      docs.flushAll();
    }
    function handleVisibility() {
      if (document.visibilityState === "hidden") flush();
    }
    function handleBeforeUnload(event: BeforeUnloadEvent) {
      flush();
      if (docs.hasUnsaved()) {
        event.preventDefault();
        event.returnValue = "";
      }
    }
    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("pagehide", flush);
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("beforeunload", handleBeforeUnload);
    };
  }, [docs]);

  // Drawers on narrow screens: move focus in, close on Escape.
  useEffect(() => {
    if (!narrow || !panels.drawer) return;
    drawerRef.current?.focus();
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !palette) panels.setDrawer(null);
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [narrow, palette, panels]);

  const showLeft = !narrow && !panels.leftCollapsed;
  const showRight = !narrow && !panels.rightCollapsed;
  const columns = [
    showLeft ? `${panels.leftWidth}px` : null,
    showLeft ? "0px" : null,
    "minmax(0, 1fr)",
    showRight ? "0px" : null,
    showRight ? `${panels.rightWidth}px` : null
  ]
    .filter(Boolean)
    .join(" ");

  function togglePanel(side: "left" | "right") {
    if (narrow) panels.setDrawer(panels.drawer === side ? null : side);
    else panels.setCollapsed(side, side === "left" ? !panels.leftCollapsed : !panels.rightCollapsed);
  }

  const themeCommand = commands.find((command) => command.id === "theme");

  return (
    <div className={styles.root}>
      <header className={styles.topbar}>
        <Link to={`/gm-tools/campaign-manager/${campaignId}`} className={styles.back}>
          <ArrowLeft size={14} aria-hidden="true" />
          <span className={styles.backLabel}>Campaign</span>
        </Link>
        <h1 className={styles.title}>
          GM Vault
          {campaignName ? <span className={styles.campaign}>{campaignName}</span> : null}
        </h1>
        <button type="button" className={clsx(controls.iconButton, (narrow ? panels.drawer === "left" : showLeft) && controls.iconButtonActive)} aria-label="Toggle file panel (Alt+B)" title="Toggle file panel (Alt+B)" aria-pressed={narrow ? panels.drawer === "left" : showLeft} onClick={() => togglePanel("left")}>
          <PanelLeft size={16} aria-hidden="true" />
        </button>
        <button type="button" className={styles.palette} onClick={() => setPalette("commands")} aria-label="Search pages and run commands (Ctrl or Cmd+K)">
          <Search size={14} aria-hidden="true" />
          <span className={styles.paletteLabel}>Search or run a command</span>
          <kbd className={styles.paletteKey}>Ctrl K</kbd>
        </button>
        <button type="button" className={controls.iconButton} aria-label="Open today's note (Alt+D)" title="Today's note (Alt+D)" onClick={() => void vault.openDailyNote()}>
          <CalendarCheck size={16} aria-hidden="true" />
        </button>
        <button type="button" className={controls.iconButton} aria-label="Open graph (Alt+G)" title="Graph (Alt+G)" onClick={vault.openGraph}>
          <Network size={16} aria-hidden="true" />
        </button>
        <button type="button" className={controls.iconButton} aria-label="Switch theme" title="Switch theme" onClick={() => themeCommand?.run()}>
          <Moon size={16} aria-hidden="true" />
        </button>
        <button type="button" className={controls.iconButton} aria-label="Keyboard shortcuts (?)" title="Keyboard shortcuts (?)" onClick={() => setShortcutsOpen(true)}>
          <Keyboard size={16} aria-hidden="true" />
        </button>
        <button type="button" className={clsx(controls.iconButton, (narrow ? panels.drawer === "right" : showRight) && controls.iconButtonActive)} aria-label="Toggle details panel (Alt+Shift+B)" title="Toggle details panel (Alt+Shift+B)" aria-pressed={narrow ? panels.drawer === "right" : showRight} onClick={() => togglePanel("right")}>
          <PanelRight size={16} aria-hidden="true" />
        </button>
      </header>

      <div className={styles.body} style={{ gridTemplateColumns: columns }}>
        {showLeft ? (
          <>
            <aside className={styles.sidePanel} aria-label="File explorer">
              <Explorer />
            </aside>
            <PanelResizer side="left" width={panels.leftWidth} onResize={(width) => panels.setWidth("left", width)} />
          </>
        ) : null}
        <main className={styles.center}>
          <Workspace />
        </main>
        {showRight ? (
          <>
            <PanelResizer side="right" width={panels.rightWidth} onResize={(width) => panels.setWidth("right", width)} />
            <aside className={styles.sidePanel} aria-label="Page details">
              <Sidebar />
            </aside>
          </>
        ) : null}
      </div>

      {narrow && panels.drawer ? (
        <div className={styles.drawerBackdrop} role="presentation" onClick={() => panels.setDrawer(null)}>
          <aside
            ref={drawerRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-label={panels.drawer === "left" ? "File explorer" : "Page details"}
            className={clsx(styles.drawer, panels.drawer === "right" && styles.drawerRight)}
            onClick={(event) => event.stopPropagation()}
          >
            {panels.drawer === "left" ? <Explorer /> : <Sidebar />}
          </aside>
        </div>
      ) : null}

      {palette ? <CommandPalette mode={palette} commands={commands} onClose={() => setPalette(null)} /> : null}
      {shortcutsOpen ? <ShortcutsDialog commands={commands} onClose={() => setShortcutsOpen(false)} /> : null}
      {historyPageId ? <HistoryDrawer pageId={historyPageId} onClose={() => setHistoryPageId(null)} /> : null}
      <ToastHost />
    </div>
  );
}

function VaultPage() {
  const { campaignId } = useParams();
  const authStatus = useAppSelector((state) => state.auth.status);

  if (!campaignId) return null;

  if (authStatus !== "authenticated") {
    return (
      <div className={styles.gate}>
        <p>Sign in to open the GM Vault.</p>
        <Link to="/login">Sign in</Link>
      </div>
    );
  }

  return (
    <VaultProvider campaignId={campaignId} key={campaignId}>
      <VaultShell campaignId={campaignId} />
    </VaultProvider>
  );
}

export default VaultPage;
