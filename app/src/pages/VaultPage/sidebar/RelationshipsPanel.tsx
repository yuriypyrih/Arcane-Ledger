import { Pencil, Plus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { isApiAbortError } from "../../../api/client";
import {
  createVaultRelationship,
  deleteVaultRelationship,
  listVaultRelationships,
  updateVaultRelationship,
  VAULT_CANON_STATUSES,
  VAULT_CREATABLE_RELATIONSHIP_TYPES,
  type VaultCanonStatus,
  type VaultQuickSwitchItem,
  type VaultRelationshipType,
  type VaultRelationshipView
} from "../../../api/vault";
import PagePicker from "../components/PagePicker";
import { CANON_META, ENTITY_META, RELATIONSHIP_LABELS, relationshipColor } from "../entityMeta";
import { useDocument } from "../model/useDocument";
import { useVault } from "../model/VaultContext";
import EgoGraph from "./EgoGraph";
import controls from "../vaultControls.module.css";
import styles from "./sidebar.module.css";

function phraseFor(type: string, label?: string) {
  if (type === "custom") return label?.trim() || "related to";
  return (RELATIONSHIP_LABELS[type] ?? type).toLowerCase();
}

type FormValues = { type: VaultRelationshipType; label: string; notes: string; canonStatus: VaultCanonStatus };

function RelationshipFields({ values, onChange }: { values: FormValues; onChange: (values: FormValues) => void }) {
  return (
    <>
      <select className={controls.select} aria-label="Relationship type" value={values.type} onChange={(event) => onChange({ ...values, type: event.target.value as VaultRelationshipType })}>
        {VAULT_CREATABLE_RELATIONSHIP_TYPES.map((type) => (
          <option key={type} value={type}>
            {type === "custom" ? "Custom..." : (RELATIONSHIP_LABELS[type] ?? type)}
          </option>
        ))}
      </select>
      <input
        className={controls.input}
        aria-label={values.type === "custom" ? "Custom label (required)" : "Custom label (optional)"}
        placeholder={values.type === "custom" ? "Label, for example \"owes a debt to\"" : "Label (optional)"}
        maxLength={100}
        value={values.label}
        onChange={(event) => onChange({ ...values, label: event.target.value })}
      />
      <textarea className={controls.textarea} aria-label="Relationship notes" rows={2} maxLength={2000} placeholder="Notes" value={values.notes} onChange={(event) => onChange({ ...values, notes: event.target.value })} />
      <select className={controls.select} aria-label="Canon status of this relationship" value={values.canonStatus} onChange={(event) => onChange({ ...values, canonStatus: event.target.value as VaultCanonStatus })}>
        {VAULT_CANON_STATUSES.map((status) => (
          <option key={status} value={status}>
            {CANON_META[status].label}
          </option>
        ))}
      </select>
    </>
  );
}

/** Relationships of the focused page, both directions, with the correct inverse wording. */
function RelationshipsPanel({ pageId }: { pageId: string }) {
  const { campaignId, notify, openPage, tree } = useVault();
  const doc = useDocument(pageId);
  const [items, setItems] = useState<VaultRelationshipView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [target, setTarget] = useState<VaultQuickSwitchItem | null>(null);
  const [form, setForm] = useState<FormValues>({ type: "ally", label: "", notes: "", canonStatus: "canon" });
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<FormValues>({ type: "ally", label: "", notes: "", canonStatus: "canon" });
  const [busy, setBusy] = useState(false);
  const readOnly = doc?.draft?.archivedAt != null;
  const pageTitle = doc?.draft?.title ?? tree.pagesById.get(pageId)?.title ?? "This page";
  const entityType = doc?.draft?.entityType ?? "note";
  const pageCount = tree.pages.length;

  const load = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const result = await listVaultRelationships(campaignId, pageId, { suppressFailureToast: true, signal });
        setItems(result.items);
        setError(null);
      } catch (caught) {
        if (!isApiAbortError(caught)) setError(caught instanceof Error ? caught.message : "Relationships could not be loaded.");
      }
    },
    [campaignId, pageId]
  );

  useEffect(() => {
    const controller = new AbortController();
    setItems(null);
    void load(controller.signal);
    return () => controller.abort();
  }, [load, pageCount]);

  async function add() {
    if (!target) return;
    if (form.type === "custom" && !form.label.trim()) {
      notify("A custom relationship needs a label.", "warning");
      return;
    }
    setBusy(true);
    try {
      await createVaultRelationship(
        campaignId,
        { fromPageId: pageId, toPageId: target.id, type: form.type, label: form.label.trim() || undefined, notes: form.notes.trim() || undefined, canonStatus: form.canonStatus },
        { suppressFailureToast: true }
      );
      setAdding(false);
      setTarget(null);
      setForm({ type: "ally", label: "", notes: "", canonStatus: "canon" });
      await load();
    } catch (caught) {
      notify(caught instanceof Error ? caught.message : "Could not add the relationship.", "error");
    } finally {
      setBusy(false);
    }
  }

  function startEdit(item: VaultRelationshipView) {
    setEditingId(item.id);
    setEditForm({ type: item.storedType, label: item.storedLabel, notes: item.notes, canonStatus: item.canonStatus });
  }

  async function saveEdit(item: VaultRelationshipView) {
    if (editForm.type === "custom" && !editForm.label.trim()) {
      notify("A custom relationship needs a label.", "warning");
      return;
    }
    setBusy(true);
    try {
      await updateVaultRelationship(campaignId, item.id, { type: editForm.type, label: editForm.label.trim(), notes: editForm.notes.trim(), canonStatus: editForm.canonStatus }, { suppressFailureToast: true });
      setEditingId(null);
      await load();
    } catch (caught) {
      notify(caught instanceof Error ? caught.message : "Could not save the relationship.", "error");
    } finally {
      setBusy(false);
    }
  }

  async function remove(item: VaultRelationshipView) {
    setBusy(true);
    try {
      await deleteVaultRelationship(campaignId, item.id, { suppressFailureToast: true });
      await load();
    } catch (caught) {
      notify(caught instanceof Error ? caught.message : "Could not remove the relationship.", "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={styles.panel}>
      {error ? <p className={controls.error}>{error}</p> : null}

      {entityType === "npc" && items && items.length > 0 ? (
        <section className={styles.section} aria-label="Relationship map">
          <h3 className={controls.sectionTitle}>Relationship map</h3>
          <EgoGraph title={pageTitle} entityColor={ENTITY_META.npc.color} relationships={items} onOpen={(id) => openPage(id)} />
        </section>
      ) : null}

      <section className={styles.section} aria-label="Relationships">
        <div className={styles.sectionHead}>
          <h3 className={controls.sectionTitle}>Relationships ({items?.length ?? 0})</h3>
          {!readOnly && !adding ? (
            <button type="button" className={controls.textButton} onClick={() => setAdding(true)}>
              <Plus size={12} aria-hidden="true" /> Add
            </button>
          ) : null}
        </div>

        {adding ? (
          <div className={styles.relForm}>
            <p className={controls.muted}>
              {pageTitle} is {phraseFor(form.type, form.label)} {target ? target.title : "..."}
            </p>
            <PagePicker label="Related page" excludeId={pageId} selected={target} onSelect={setTarget} />
            <RelationshipFields values={form} onChange={setForm} />
            <div className={styles.formActions}>
              <button type="button" className={controls.textButton} onClick={() => { setAdding(false); setTarget(null); }}>
                Cancel
              </button>
              <button type="button" className={controls.textButton} disabled={!target || busy} onClick={() => void add()}>
                Add relationship
              </button>
            </div>
          </div>
        ) : null}

        {items && items.length === 0 && !adding ? <p className={controls.muted}>No relationships yet.</p> : null}
        <ul className={styles.list}>
          {items?.map((item) => {
            const color = relationshipColor(item.type);
            const wording = item.type === "custom" ? item.label || "Related to" : (RELATIONSHIP_LABELS[item.type] ?? item.type);
            const fromTitle = item.fromPageId === pageId ? pageTitle : item.otherPage.title;
            const toTitle = item.toPageId === pageId ? pageTitle : item.otherPage.title;
            return (
              <li key={item.id} className={styles.relRow} style={{ borderLeftColor: color }}>
                <div className={styles.relHead}>
                  <span className={styles.relKind} style={{ color }}>{wording}</span>
                  <button type="button" className={styles.relTarget} onClick={() => openPage(item.otherPage.id)}>
                    {item.otherPage.title}
                  </button>
                  {item.canonStatus !== "canon" ? <span className={controls.chip}>{CANON_META[item.canonStatus].label}</span> : null}
                  {!readOnly ? (
                    <>
                      <button type="button" className={controls.iconButton} aria-label={`Edit relationship with ${item.otherPage.title}`} onClick={() => (editingId === item.id ? setEditingId(null) : startEdit(item))}>
                        <Pencil size={13} aria-hidden="true" />
                      </button>
                      <button type="button" className={controls.iconButton} aria-label={`Remove relationship with ${item.otherPage.title}`} disabled={busy} onClick={() => void remove(item)}>
                        <Trash2 size={13} aria-hidden="true" />
                      </button>
                    </>
                  ) : null}
                </div>
                {item.notes && editingId !== item.id ? <span className={styles.snippet}>{item.notes}</span> : null}
                {editingId === item.id ? (
                  <div className={styles.relForm}>
                    <p className={controls.muted}>
                      Stored as: {fromTitle} is {phraseFor(editForm.type, editForm.label)} {toTitle}
                    </p>
                    <RelationshipFields values={editForm} onChange={setEditForm} />
                    <div className={styles.formActions}>
                      <button type="button" className={controls.textButton} onClick={() => setEditingId(null)}>
                        Cancel
                      </button>
                      <button type="button" className={controls.textButton} disabled={busy} onClick={() => void saveEdit(item)}>
                        Save
                      </button>
                    </div>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}

export default RelationshipsPanel;
