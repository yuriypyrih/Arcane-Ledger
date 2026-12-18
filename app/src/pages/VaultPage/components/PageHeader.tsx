import { ChevronRight, History } from "lucide-react";
import { useEffect, useState } from "react";
import SegmentedToggle from "../../../components/SegmentedToggle";
import {
  VAULT_CANON_STATUSES,
  VAULT_ENTITY_TYPES,
  type NpcProfile,
  type VaultCanonStatus,
  type VaultEntityType,
  type VaultPage
} from "../../../api/vault";
import EntityIcon from "../EntityIcon";
import { CANON_META, ENTITY_META } from "../entityMeta";
import type { DocumentState } from "../model/documentStore";
import { useVault, type ViewMode } from "../model/VaultContext";
import { folderPathOf } from "../model/useVaultTree";
import SaveStatus from "./SaveStatus";
import controls from "../vaultControls.module.css";
import styles from "./PageView.module.css";

const VIEW_OPTIONS: Array<{ label: string; value: ViewMode }> = [
  { label: "Edit", value: "edit" },
  { label: "Split", value: "split" },
  { label: "Preview", value: "preview" }
];

const NPC_TEXT_KEYS = [
  "portraitUrl", "race", "species", "age", "gender", "occupation", "alignment", "currentLocation",
  "status", "personality", "appearance", "voice", "mannerisms", "motivations", "fears", "desires",
  "secrets", "background", "gmOnlyNotes", "playerKnowledge"
] as const;

/** Keeps only what a strict NPC profile accepts, so switching a page to NPC never fails validation. */
function toNpcProfile(profile: Record<string, unknown>): NpcProfile {
  const result: Record<string, unknown> = {};
  for (const key of NPC_TEXT_KEYS) {
    const value = profile[key];
    if (typeof value === "string" && value !== "") result[key] = value;
  }
  for (const key of ["aliases", "affiliations"] as const) {
    const value = profile[key];
    if (Array.isArray(value) && value.every((item) => typeof item === "string")) result[key] = value;
  }
  const custom = profile.customFields;
  if (Array.isArray(custom) && custom.every((item) => typeof item?.label === "string" && typeof item?.value === "string")) {
    result.customFields = custom;
  }
  return result as NpcProfile;
}

type PageHeaderProps = {
  doc: DocumentState & { draft: VaultPage };
  readOnly: boolean;
  showViewMode: boolean;
};

function PageHeader({ doc, readOnly, showViewMode }: PageHeaderProps) {
  const { docs, tree, panels, setExplorerMode, setSelectedFolderId, setHistoryPageId, viewMode, setViewMode, notify } = useVault();
  const { draft } = doc;
  const [titleText, setTitleText] = useState(draft.title);
  const [titleFocused, setTitleFocused] = useState(false);
  const folderId = tree.pagesById.get(draft.id)?.folderId ?? draft.folderId;
  const path = folderPathOf(folderId, tree.foldersById);

  useEffect(() => {
    if (!titleFocused) setTitleText(draft.title);
  }, [draft.title, titleFocused]);

  function commitTitle() {
    const next = titleText.trim();
    if (next === draft.title) {
      setTitleText(draft.title);
      return;
    }
    if (next === "" || /[[\]|#^\n\r]/.test(next)) {
      notify("A title is required and cannot contain [ ] | # ^ or line breaks.", "warning");
      setTitleText(draft.title);
      return;
    }
    docs.edit(draft.id, { title: next }, true);
  }

  function changeType(entityType: VaultEntityType) {
    docs.edit(
      draft.id,
      { entityType, profile: entityType === "npc" ? toNpcProfile(draft.profile) : draft.profile },
      true
    );
  }

  function revealFolder(id: string) {
    setSelectedFolderId(id);
    setExplorerMode("files");
    panels.setCollapsed("left", false);
    panels.setDrawer("left");
  }

  return (
    <header className={styles.header}>
      <div className={styles.crumbRow}>
        <nav aria-label="Breadcrumb" className={styles.crumbs}>
          <ol>
            <li>
              <button type="button" className={styles.crumb} onClick={() => setSelectedFolderId(null)}>
                Vault
              </button>
            </li>
            {path.map((folder) => (
              <li key={folder.id}>
                <ChevronRight size={11} aria-hidden="true" />
                <button type="button" className={styles.crumb} onClick={() => revealFolder(folder.id)}>
                  {folder.name}
                </button>
              </li>
            ))}
            <li aria-current="page">
              <ChevronRight size={11} aria-hidden="true" />
              <span className={styles.crumbCurrent}>{draft.title}</span>
            </li>
          </ol>
        </nav>
        <div className={styles.headerActions}>
          <SaveStatus state={doc.save} detail={doc.saveError} />
          <button type="button" className={controls.iconButton} title="Page history" aria-label="Page history" onClick={() => setHistoryPageId(draft.id)}>
            <History size={15} aria-hidden="true" />
          </button>
          {showViewMode ? (
            <SegmentedToggle ariaLabel="Editor view" options={VIEW_OPTIONS} value={viewMode} onValueChange={setViewMode} className={styles.viewToggle} />
          ) : null}
        </div>
      </div>
      <div className={styles.titleRow}>
        <EntityIcon type={draft.entityType} size={20} />
        <input
          className={styles.titleInput}
          aria-label="Page title"
          value={titleText}
          readOnly={readOnly}
          maxLength={200}
          onFocus={() => setTitleFocused(true)}
          onChange={(event) => setTitleText(event.target.value)}
          onBlur={() => {
            setTitleFocused(false);
            commitTitle();
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.blur();
            if (event.key === "Escape") {
              setTitleText(draft.title);
              event.currentTarget.blur();
            }
          }}
        />
      </div>
      <div className={styles.metaRow}>
        <label className={styles.typePicker}>
          <span className={controls.visuallyHidden}>Entity type</span>
          <select
            className={controls.select}
            value={draft.entityType}
            disabled={readOnly}
            onChange={(event) => changeType(event.target.value as VaultEntityType)}
            style={{ borderLeft: `3px solid ${ENTITY_META[draft.entityType].color}` }}
          >
            {VAULT_ENTITY_TYPES.map((type) => (
              <option key={type} value={type}>
                {ENTITY_META[type].label}
              </option>
            ))}
          </select>
        </label>
        <div role="radiogroup" aria-label="Canon status" className={styles.canon}>
          {VAULT_CANON_STATUSES.map((status: VaultCanonStatus) => (
            <button
              key={status}
              type="button"
              role="radio"
              aria-checked={draft.canonStatus === status}
              disabled={readOnly}
              title={CANON_META[status].hint}
              className={styles.canonOption}
              data-selected={draft.canonStatus === status}
              style={{ ["--canon-color" as string]: CANON_META[status].color }}
              onClick={() => docs.edit(draft.id, { canonStatus: status }, true)}
            >
              <span className={styles.canonDot} aria-hidden="true" />
              {CANON_META[status].label}
            </button>
          ))}
        </div>
      </div>
    </header>
  );
}

export default PageHeader;
