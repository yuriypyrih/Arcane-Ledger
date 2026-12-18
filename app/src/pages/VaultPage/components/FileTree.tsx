import {
  Archive,
  ChevronDown,
  ChevronRight,
  Copy,
  ExternalLink,
  Folder,
  FolderInput,
  FolderOpen,
  FilePlus,
  FolderPlus,
  MoreHorizontal,
  Pencil,
  Trash2
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent, type MouseEvent } from "react";
import clsx from "clsx";
import {
  renameVaultPage,
  VAULT_ENTITY_TYPES,
  type VaultEntityType,
  type VaultFolder,
  type VaultPageSummary
} from "../../../api/vault";
import EntityIcon from "../EntityIcon";
import { ENTITY_META } from "../entityMeta";
import { useVault } from "../model/VaultContext";
import { readPref, writePref } from "../model/localPrefs";
import ContextMenu, { type ContextMenuItem } from "./ContextMenu";
import { DeleteFolderModal, FolderPickerModal } from "./FolderModals";
import InlineNameInput from "./InlineNameInput";
import styles from "./FileTree.module.css";
import controls from "../vaultControls.module.css";

type Row =
  | { kind: "folder"; id: string; folder: VaultFolder; depth: number; expanded: boolean }
  | { kind: "page"; id: string; page: VaultPageSummary; depth: number }
  | { kind: "create"; id: string; createKind: "page" | "folder"; parentId: string | null; depth: number };

type DropZone = "before" | "after" | "into";
type DragItem = { kind: "folder" | "page"; id: string };
type MenuTarget = { x: number; y: number; target: { kind: "folder"; folder: VaultFolder } | { kind: "page"; page: VaultPageSummary } | { kind: "root" } };

/** Highest create request already applied, so remounting the tree does not replay it. */
let consumedRequest = 0;

const FORBIDDEN_TITLE = /[[\]|#^\n\r]/;

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function byOrder<T extends { sortOrder: number }>(a: T, b: T, nameA: string, nameB: string) {
  return a.sortOrder - b.sortOrder || nameA.localeCompare(nameB);
}

function descendantFolderIds(folderId: string, folders: VaultFolder[]) {
  const ids = new Set<string>([folderId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const folder of folders) {
      if (folder.parentId && ids.has(folder.parentId) && !ids.has(folder.id)) {
        ids.add(folder.id);
        grew = true;
      }
    }
  }
  return ids;
}

function FileTree() {
  const vault = useVault();
  const { tree, docs, campaignId, notify, openPage, explorerRequest, selectedFolderId, setSelectedFolderId } = vault;
  const expandedKey = `arcane-ledger:vault:${campaignId}:expanded`;
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(readPref<string[]>(expandedKey, [], isStringArray)));
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [creating, setCreating] = useState<{ kind: "page" | "folder"; parentId: string | null } | null>(null);
  const [createType, setCreateType] = useState<VaultEntityType>("note");
  const [menu, setMenu] = useState<MenuTarget | null>(null);
  const [moveTarget, setMoveTarget] = useState<{ kind: "folder" | "page"; id: string } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<VaultFolder | null>(null);
  const [drag, setDrag] = useState<DragItem | null>(null);
  const [drop, setDrop] = useState<{ id: string; zone: DropZone } | "root" | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    writePref(expandedKey, [...expanded]);
  }, [expanded, expandedKey]);

  const expand = useCallback((id: string | null) => {
    if (!id) return;
    setExpanded((current) => (current.has(id) ? current : new Set(current).add(id)));
  }, []);

  // A request from the palette or a shortcut starts an inline create row.
  useEffect(() => {
    if (!explorerRequest || explorerRequest.nonce <= consumedRequest) return;
    if (explorerRequest.kind === "search") return;
    consumedRequest = explorerRequest.nonce;
    const parentId = explorerRequest.parentId ?? selectedFolderId;
    expand(parentId);
    setCreateType("note");
    setCreating({ kind: explorerRequest.kind === "new-page" ? "page" : "folder", parentId });
  }, [explorerRequest, expand, selectedFolderId]);

  const rows = useMemo(() => {
    const folderChildren = new Map<string | null, VaultFolder[]>();
    for (const folder of tree.folders) {
      const list = folderChildren.get(folder.parentId) ?? [];
      list.push(folder);
      folderChildren.set(folder.parentId, list);
    }
    const pageChildren = new Map<string | null, VaultPageSummary[]>();
    for (const page of tree.pages) {
      const list = pageChildren.get(page.folderId) ?? [];
      list.push(page);
      pageChildren.set(page.folderId, list);
    }

    const result: Row[] = [];
    function createRow(parentId: string | null, depth: number) {
      if (creating && creating.parentId === parentId) {
        result.push({ kind: "create", id: `create:${parentId ?? "root"}`, createKind: creating.kind, parentId, depth });
      }
    }
    function walk(parentId: string | null, depth: number) {
      createRow(parentId, depth);
      const folders = [...(folderChildren.get(parentId) ?? [])].sort((a, b) => byOrder(a, b, a.name, b.name));
      for (const folder of folders) {
        const isExpanded = expanded.has(folder.id) || (creating?.parentId === folder.id);
        result.push({ kind: "folder", id: folder.id, folder, depth, expanded: isExpanded });
        if (isExpanded) walk(folder.id, depth + 1);
      }
      const pages = [...(pageChildren.get(parentId) ?? [])].sort((a, b) => byOrder(a, b, a.title, b.title));
      for (const page of pages) result.push({ kind: "page", id: page.id, page, depth });
    }
    walk(null, 0);
    return result;
  }, [tree.folders, tree.pages, expanded, creating]);

  const focusable = rows.filter((row): row is Exclude<Row, { kind: "create" }> => row.kind !== "create");

  useEffect(() => {
    if (focusedId === null || !focusable.some((row) => row.id === focusedId)) {
      setFocusedId(focusable[0]?.id ?? null);
    }
  }, [focusable, focusedId]);

  function focusRow(id: string) {
    setFocusedId(id);
    requestAnimationFrame(() => {
      containerRef.current?.querySelector<HTMLElement>(`[data-row-id="${id}"]`)?.focus();
    });
  }

  function startCreate(kind: "page" | "folder", parentId: string | null) {
    expand(parentId);
    setCreateType("note");
    setCreating({ kind, parentId });
  }

  async function commitCreate(name: string) {
    const request = creating;
    setCreating(null);
    if (!request) return;
    if (FORBIDDEN_TITLE.test(name) && request.kind === "page") {
      notify("Titles cannot contain [ ] | # ^ or line breaks.", "warning");
      return;
    }

    if (request.kind === "page") {
      await vault.createPageAndOpen({ title: name, folderId: request.parentId, entityType: createType });
    } else {
      try {
        const folder = await tree.createFolder(name, request.parentId);
        expand(folder.id);
        setSelectedFolderId(folder.id);
      } catch (error) {
        notify(error instanceof Error ? error.message : "The folder could not be created.", "error");
      }
    }
  }

  async function commitRename(row: Row, name: string) {
    setRenamingId(null);
    try {
      if (row.kind === "folder") {
        await tree.patchFolder(row.folder.id, { name });
      } else if (row.kind === "page") {
        if (FORBIDDEN_TITLE.test(name)) {
          notify("Titles cannot contain [ ] | # ^ or line breaks.", "warning");
          return;
        }
        await docs.flush(row.page.id);
        const result = await renameVaultPage(campaignId, row.page.id, { title: name, rewriteLinks: true }, { suppressFailureToast: true });
        tree.upsertSummary(result.page);
        docs.adopt(result.page);
        if (result.rewrittenPages > 0) notify(`Renamed. Updated links in ${result.rewrittenPages} page(s).`, "success");
      }
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not rename.", "error");
    }
  }

  async function archivePage(page: VaultPageSummary) {
    try {
      await docs.flush(page.id);
      const archived = await tree.archivePage(page.id);
      docs.adopt(archived);
      notify(`Archived "${page.title}". Restore it from the Archive view.`, "success");
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not archive the page.", "error");
    }
  }

  async function moveTo(item: { kind: "folder" | "page"; id: string }, folderId: string | null) {
    try {
      if (item.kind === "page") await tree.movePage(item.id, folderId);
      else await tree.patchFolder(item.id, { parentId: folderId });
      expand(folderId);
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not move.", "error");
    }
  }

  /** Re-numbers a sibling list so the dragged item lands at `index`, writing only what changed. */
  async function reorder(item: DragItem, parentId: string | null, anchorId: string, zone: "before" | "after") {
    try {
      if (item.kind === "page") {
        const siblings = tree.pages
          .filter((page) => page.folderId === parentId && page.id !== item.id)
          .sort((a, b) => byOrder(a, b, a.title, b.title));
        const anchorIndex = siblings.findIndex((page) => page.id === anchorId);
        const dragged = tree.pagesById.get(item.id);
        if (!dragged || anchorIndex === -1) return;
        siblings.splice(anchorIndex + (zone === "after" ? 1 : 0), 0, dragged);
        for (const [index, page] of siblings.entries()) {
          if (page.id === item.id || page.sortOrder !== index) {
            await tree.movePage(page.id, parentId, index);
          }
        }
      } else {
        const siblings = tree.folders
          .filter((folder) => folder.parentId === parentId && folder.id !== item.id)
          .sort((a, b) => byOrder(a, b, a.name, b.name));
        const anchorIndex = siblings.findIndex((folder) => folder.id === anchorId);
        const dragged = tree.foldersById.get(item.id);
        if (!dragged || anchorIndex === -1) return;
        siblings.splice(anchorIndex + (zone === "after" ? 1 : 0), 0, dragged);
        for (const [index, folder] of siblings.entries()) {
          if (folder.id === item.id) {
            await tree.patchFolder(folder.id, { parentId, sortOrder: index });
          } else if (folder.sortOrder !== index) {
            await tree.patchFolder(folder.id, { sortOrder: index });
          }
        }
      }
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not reorder.", "error");
      void tree.refresh();
    }
  }

  function zoneFor(event: DragEvent<HTMLElement>, row: Row): DropZone {
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = (event.clientY - rect.top) / rect.height;
    if (row.kind === "folder") return ratio < 0.25 ? "before" : ratio > 0.75 ? "after" : "into";
    return ratio < 0.5 ? "before" : "after";
  }

  function canDrop(item: DragItem, row: Row): boolean {
    if (row.kind === "create") return false;
    if (item.id === row.id) return false;
    if (item.kind === "folder" && row.kind === "folder") {
      return !descendantFolderIds(item.id, tree.folders).has(row.id);
    }
    if (item.kind === "folder" && row.kind === "page") {
      const target = row.page.folderId;
      return target === null || !descendantFolderIds(item.id, tree.folders).has(target);
    }
    return true;
  }

  function handleDrop(row: Row, zone: DropZone) {
    const item = drag;
    setDrag(null);
    setDrop(null);
    if (!item || !canDrop(item, row)) return;

    if (row.kind === "folder") {
      if (item.kind === "folder" && zone !== "into") {
        void reorder(item, row.folder.parentId, row.id, zone);
      } else {
        void moveTo(item, row.id);
      }
    } else if (row.kind === "page") {
      if (item.kind === "page") void reorder(item, row.page.folderId, row.id, zone === "into" ? "after" : zone);
      else void moveTo(item, row.page.folderId);
    }
  }

  function openMenu(event: { clientX: number; clientY: number }, target: MenuTarget["target"]) {
    setMenu({ x: event.clientX, y: event.clientY, target });
  }

  function menuItems(target: MenuTarget["target"]): ContextMenuItem[] {
    if (target.kind === "root") {
      return [
        { kind: "item", label: "New page", icon: <FilePlus size={14} />, onSelect: () => startCreate("page", null) },
        { kind: "item", label: "New folder", icon: <FolderPlus size={14} />, onSelect: () => startCreate("folder", null) }
      ];
    }
    if (target.kind === "folder") {
      const { folder } = target;
      return [
        { kind: "item", label: "New page here", icon: <FilePlus size={14} />, onSelect: () => startCreate("page", folder.id) },
        { kind: "item", label: "New folder here", icon: <FolderPlus size={14} />, onSelect: () => startCreate("folder", folder.id) },
        { kind: "separator" },
        { kind: "item", label: "Rename", icon: <Pencil size={14} />, onSelect: () => setRenamingId(folder.id) },
        { kind: "item", label: "Move to...", icon: <FolderInput size={14} />, onSelect: () => setMoveTarget({ kind: "folder", id: folder.id }) },
        { kind: "separator" },
        { kind: "item", label: "Delete folder...", icon: <Trash2 size={14} />, danger: true, onSelect: () => setDeleteTarget(folder) }
      ];
    }
    const { page } = target;
    return [
      { kind: "item", label: "Open", icon: <ExternalLink size={14} />, onSelect: () => openPage(page.id) },
      { kind: "item", label: "Open to the side", icon: <ExternalLink size={14} />, onSelect: () => openPage(page.id, { side: true }) },
      { kind: "separator" },
      { kind: "item", label: "Rename", icon: <Pencil size={14} />, onSelect: () => setRenamingId(page.id) },
      { kind: "item", label: "Move to...", icon: <FolderInput size={14} />, onSelect: () => setMoveTarget({ kind: "page", id: page.id }) },
      {
        kind: "item",
        label: "Copy [[link]]",
        icon: <Copy size={14} />,
        onSelect: () => {
          navigator.clipboard
            ?.writeText(`[[${page.title}]]`)
            .then(() => notify("Link copied.", "success"))
            .catch(() => notify("Could not copy the link.", "warning"));
        }
      },
      { kind: "separator" },
      { kind: "item", label: "Archive", icon: <Archive size={14} />, danger: true, onSelect: () => void archivePage(page) }
    ];
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const target = event.target as HTMLElement;
    if (target.tagName === "INPUT" || target.tagName === "SELECT") return;
    const index = focusable.findIndex((row) => row.id === focusedId);
    const row = focusable[index];
    if (!row) return;

    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        if (focusable[index + 1]) focusRow(focusable[index + 1]!.id);
        break;
      case "ArrowUp":
        event.preventDefault();
        if (focusable[index - 1]) focusRow(focusable[index - 1]!.id);
        break;
      case "Home":
        event.preventDefault();
        focusRow(focusable[0]!.id);
        break;
      case "End":
        event.preventDefault();
        focusRow(focusable[focusable.length - 1]!.id);
        break;
      case "ArrowRight":
        if (row.kind === "folder") {
          event.preventDefault();
          if (!row.expanded) expand(row.id);
          else if (focusable[index + 1]) focusRow(focusable[index + 1]!.id);
        }
        break;
      case "ArrowLeft":
        if (row.kind === "folder" && row.expanded) {
          event.preventDefault();
          setExpanded((current) => {
            const next = new Set(current);
            next.delete(row.id);
            return next;
          });
        } else {
          const parentId = row.kind === "folder" ? row.folder.parentId : row.page.folderId;
          if (parentId) {
            event.preventDefault();
            focusRow(parentId);
          }
        }
        break;
      case "Enter":
      case " ":
        event.preventDefault();
        activate(row);
        break;
      case "F2":
        event.preventDefault();
        setRenamingId(row.id);
        break;
      case "Delete":
        event.preventDefault();
        if (row.kind === "page") void archivePage(row.page);
        else if (row.kind === "folder") setDeleteTarget(row.folder);
        break;
      case "ContextMenu":
      case "F10": {
        if (event.key === "F10" && !event.shiftKey) break;
        event.preventDefault();
        const rect = (event.target as HTMLElement).getBoundingClientRect();
        openMenu({ clientX: rect.left + 24, clientY: rect.bottom }, row.kind === "folder" ? { kind: "folder", folder: row.folder } : { kind: "page", page: row.page });
        break;
      }
    }
  }

  function activate(row: Row) {
    if (row.kind === "folder") {
      setSelectedFolderId(row.id);
      setExpanded((current) => {
        const next = new Set(current);
        if (next.has(row.id)) next.delete(row.id);
        else next.add(row.id);
        return next;
      });
    } else if (row.kind === "page") {
      setSelectedFolderId(row.page.folderId);
      openPage(row.page.id);
    }
  }

  const activePageId = vault.focusedPageId;
  const moveDisabled = useMemo(
    () => (moveTarget?.kind === "folder" ? descendantFolderIds(moveTarget.id, tree.folders) : undefined),
    [moveTarget, tree.folders]
  );
  const moveCurrent = moveTarget
    ? moveTarget.kind === "folder"
      ? (tree.foldersById.get(moveTarget.id)?.parentId ?? null)
      : (tree.pagesById.get(moveTarget.id)?.folderId ?? null)
    : null;

  if (tree.status === "loading") return <p className={controls.empty}>Loading the vault...</p>;
  if (tree.status === "error") {
    return (
      <div className={styles.errorBox}>
        <p className={controls.error}>{tree.error}</p>
        <button type="button" className={controls.textButton} onClick={() => void tree.refresh()}>
          Try again
        </button>
      </div>
    );
  }

  return (
    <>
      <div
        ref={containerRef}
        role="tree"
        aria-label="Vault files"
        className={clsx(styles.tree, drop === "root" && styles.rootDrop)}
        onKeyDown={handleKeyDown}
        onContextMenu={(event) => {
          if (event.target === event.currentTarget) {
            event.preventDefault();
            openMenu(event, { kind: "root" });
          }
        }}
        onDragOver={(event) => {
          if (drag && event.target === event.currentTarget) {
            event.preventDefault();
            setDrop("root");
          }
        }}
        onDrop={(event) => {
          if (drag && event.target === event.currentTarget) {
            event.preventDefault();
            const item = drag;
            setDrag(null);
            setDrop(null);
            void moveTo(item, null);
          }
        }}
      >
        {rows.length === 0 ? (
          <p className={controls.empty}>No pages yet. Use the buttons above to create the first page or folder.</p>
        ) : null}
        {rows.map((row) => {
          if (row.kind === "create") {
            return (
              <InlineNameInput
                key={row.id}
                depth={row.depth}
                label={row.createKind === "page" ? "New page title" : "New folder name"}
                placeholder={row.createKind === "page" ? "Page title" : "Folder name"}
                icon={row.createKind === "page" ? <EntityIcon type={createType} /> : <Folder size={14} aria-hidden="true" />}
                trailing={
                  row.createKind === "page" ? (
                    <select
                      className={styles.typeSelect}
                      aria-label="Entity type"
                      data-inline-trailing="true"
                      value={createType}
                      onChange={(event) => {
                        setCreateType(event.target.value as VaultEntityType);
                        (event.target.previousElementSibling as HTMLElement | null)?.focus();
                      }}
                      onKeyDown={(event) => event.stopPropagation()}
                    >
                      {VAULT_ENTITY_TYPES.map((type) => (
                        <option key={type} value={type}>
                          {vault.templates.find((template) => template.entityType === type)?.name ?? ENTITY_META[type].label}
                        </option>
                      ))}
                    </select>
                  ) : null
                }
                onCommit={(value) => void commitCreate(value)}
                onCancel={() => setCreating(null)}
              />
            );
          }

          const isFolder = row.kind === "folder";
          const label = isFolder ? row.folder.name : row.page.title;
          const isRenaming = renamingId === row.id;
          const isActive = row.kind === "page" && row.id === activePageId;
          const dropState = drop && drop !== "root" && drop.id === row.id ? drop.zone : null;

          if (isRenaming) {
            return (
              <InlineNameInput
                key={row.id}
                depth={row.depth}
                label={`Rename ${label}`}
                initialValue={label}
                icon={isFolder ? <Folder size={14} aria-hidden="true" /> : <EntityIcon type={row.page.entityType} />}
                onCommit={(value) => void commitRename(row, value)}
                onCancel={() => setRenamingId(null)}
              />
            );
          }

          return (
            <div
              key={row.id}
              role="treeitem"
              aria-level={row.depth + 1}
              aria-expanded={isFolder ? row.expanded : undefined}
              aria-selected={isActive || (isFolder && selectedFolderId === row.id)}
              data-row-id={row.id}
              tabIndex={focusedId === row.id ? 0 : -1}
              draggable
              className={clsx(
                styles.row,
                isActive && styles.rowActive,
                isFolder && selectedFolderId === row.id && styles.rowSelectedFolder,
                dropState === "before" && styles.dropBefore,
                dropState === "after" && styles.dropAfter,
                dropState === "into" && styles.dropInto,
                drag?.id === row.id && styles.dragging
              )}
              style={{ paddingLeft: `${0.4 + row.depth * 0.9}rem` }}
              onFocus={() => setFocusedId(row.id)}
              onClick={() => activate(row)}
              onDoubleClick={() => setRenamingId(row.id)}
              onContextMenu={(event: MouseEvent) => {
                event.preventDefault();
                event.stopPropagation();
                openMenu(event, row.kind === "folder" ? { kind: "folder", folder: row.folder } : { kind: "page", page: row.page });
              }}
              onDragStart={(event) => {
                event.dataTransfer.effectAllowed = "move";
                event.dataTransfer.setData("text/plain", row.id);
                setDrag({ kind: row.kind as "folder" | "page", id: row.id });
              }}
              onDragEnd={() => {
                setDrag(null);
                setDrop(null);
              }}
              onDragOver={(event) => {
                if (!drag || !canDrop(drag, row)) return;
                event.preventDefault();
                event.stopPropagation();
                const zone = zoneFor(event, row);
                setDrop((current) => (current !== "root" && current?.id === row.id && current.zone === zone ? current : { id: row.id, zone }));
              }}
              onDrop={(event) => {
                if (!drag) return;
                event.preventDefault();
                event.stopPropagation();
                handleDrop(row, zoneFor(event, row));
              }}
            >
              {isFolder ? (
                row.expanded ? <ChevronDown size={13} aria-hidden="true" /> : <ChevronRight size={13} aria-hidden="true" />
              ) : (
                <span className={styles.chevronSpace} />
              )}
              {isFolder ? (
                row.expanded ? <FolderOpen size={14} aria-hidden="true" /> : <Folder size={14} aria-hidden="true" />
              ) : (
                <EntityIcon type={row.page.entityType} />
              )}
              <span className={styles.label}>{label}</span>
              {!isFolder && row.page.canonStatus !== "canon" ? (
                <span className={styles.canonDot} data-canon={row.page.canonStatus} title={row.page.canonStatus} aria-label={row.page.canonStatus} />
              ) : null}
              <button
                type="button"
                tabIndex={-1}
                className={styles.moreButton}
                aria-label={`Actions for ${label}`}
                onClick={(event) => {
                  event.stopPropagation();
                  openMenu(event, row.kind === "folder" ? { kind: "folder", folder: row.folder } : { kind: "page", page: row.page });
                }}
              >
                <MoreHorizontal size={14} aria-hidden="true" />
              </button>
            </div>
          );
        })}
      </div>

      {menu ? (
        <ContextMenu x={menu.x} y={menu.y} label="File actions" items={menuItems(menu.target)} onClose={() => setMenu(null)} />
      ) : null}
      {moveTarget ? (
        <FolderPickerModal
          title={`Move ${moveTarget.kind === "folder" ? "folder" : "page"} to`}
          folders={tree.folders}
          disabledIds={moveDisabled}
          currentFolderId={moveCurrent}
          onCancel={() => setMoveTarget(null)}
          onPick={(folderId) => {
            const target = moveTarget;
            setMoveTarget(null);
            void moveTo(target, folderId);
          }}
        />
      ) : null}
      {deleteTarget ? (
        <DeleteFolderModal
          folderName={deleteTarget.name}
          onCancel={() => setDeleteTarget(null)}
          onConfirm={async (mode) => {
            const folder = deleteTarget;
            try {
              const result = await tree.removeFolder(folder.id, mode);
              if (selectedFolderId === folder.id) setSelectedFolderId(null);
              notify(`Deleted "${folder.name}". ${result.archivedPages} archived, ${result.movedPages} moved.`, "success");
              setDeleteTarget(null);
            } catch (error) {
              notify(error instanceof Error ? error.message : "Could not delete the folder.", "error");
            }
          }}
        />
      ) : null}
    </>
  );
}

export default FileTree;
