import ChipsEditor from "../components/ChipsEditor";
import { useDocument } from "../model/useDocument";
import { useVault } from "../model/VaultContext";
import PropertiesEditor from "./PropertiesEditor";
import controls from "../vaultControls.module.css";
import styles from "./sidebar.module.css";

function normalizeTag(raw: string): string | null {
  const tag = raw.replace(/^#/, "").trim().toLowerCase().replace(/[\s,]+/g, "-").slice(0, 40);
  return tag || null;
}

/** Tags, aliases and properties for the focused page. */
function DetailsPanel({ pageId }: { pageId: string }) {
  const { docs } = useVault();
  const doc = useDocument(pageId);
  const draft = doc?.draft;

  if (!draft) return <p className={controls.empty}>Loading...</p>;
  const readOnly = draft.archivedAt !== null;

  return (
    <div className={styles.panel}>
      <section className={styles.section}>
        <h3 className={controls.sectionTitle}>Tags</h3>
        <ChipsEditor
          label="Tags"
          prefix="#"
          values={draft.tags}
          max={30}
          disabled={readOnly}
          placeholder="Add a tag, press Enter"
          normalize={normalizeTag}
          onChange={(tags) => docs.edit(pageId, { tags }, true)}
        />
      </section>
      <section className={styles.section}>
        <h3 className={controls.sectionTitle}>Aliases</h3>
        <p className={controls.muted}>Other names that [[link]] to this page.</p>
        <ChipsEditor
          label="Aliases"
          values={draft.aliases}
          max={20}
          disabled={readOnly}
          placeholder="Add an alias, press Enter"
          normalize={(raw) => {
            const alias = raw.trim().slice(0, 200);
            if (!alias || /[[\]|#^\n\r]/.test(alias) || alias.toLowerCase() === draft.title.toLowerCase()) return null;
            return alias;
          }}
          onChange={(aliases) => docs.edit(pageId, { aliases }, true)}
        />
      </section>
      <section className={styles.section}>
        <h3 className={controls.sectionTitle}>Properties</h3>
        <PropertiesEditor properties={draft.properties} disabled={readOnly} onChange={(properties) => docs.edit(pageId, { properties })} />
      </section>
    </div>
  );
}

export default DetailsPanel;
