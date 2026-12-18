import { Plus, Trash2, User } from "lucide-react";
import { useState } from "react";
import ExternalImage from "../../../components/ExternalImage";
import type { NpcProfile } from "../../../api/vault";
import ChipsEditor from "./ChipsEditor";
import controls from "../vaultControls.module.css";
import styles from "./NpcProfileForm.module.css";

type NpcProfileFormProps = {
  profile: NpcProfile;
  readOnly: boolean;
  onChange: (profile: NpcProfile) => void;
};

const SHORT_FIELDS: Array<{ key: keyof NpcProfile; label: string }> = [
  { key: "race", label: "Race" },
  { key: "species", label: "Species" },
  { key: "age", label: "Age" },
  { key: "gender", label: "Gender" },
  { key: "occupation", label: "Occupation" },
  { key: "alignment", label: "Alignment" },
  { key: "currentLocation", label: "Current location" },
  { key: "status", label: "Status" }
];

const LONG_FIELDS: Array<{ key: keyof NpcProfile; label: string; gm?: boolean }> = [
  { key: "personality", label: "Personality" },
  { key: "appearance", label: "Appearance" },
  { key: "voice", label: "Voice" },
  { key: "mannerisms", label: "Mannerisms" },
  { key: "motivations", label: "Motivations" },
  { key: "fears", label: "Fears" },
  { key: "desires", label: "Desires" },
  { key: "secrets", label: "Secrets", gm: true },
  { key: "background", label: "Background" },
  { key: "playerKnowledge", label: "What the players know" },
  { key: "gmOnlyNotes", label: "GM-only notes", gm: true }
];

const PORTRAIT_ERROR = "Use an https:// image link.";

function textOf(profile: NpcProfile, key: keyof NpcProfile) {
  const value = profile[key];
  return typeof value === "string" ? value : "";
}

/** Structured NPC fields beside the markdown body. Edits flow through the page's autosave. */
function NpcProfileForm({ profile, readOnly, onChange }: NpcProfileFormProps) {
  const [portraitDraft, setPortraitDraft] = useState<string | null>(null);
  const portraitText = portraitDraft ?? profile.portraitUrl ?? "";
  const portraitInvalid = portraitDraft !== null && portraitDraft.trim() !== "" && !/^https:\/\//i.test(portraitDraft.trim());
  const customFields = profile.customFields ?? [];

  function setText(key: keyof NpcProfile, value: string) {
    const next = { ...profile } as Record<string, unknown>;
    if (value === "") delete next[key];
    else next[key] = value;
    onChange(next as NpcProfile);
  }

  function setList(key: "aliases" | "affiliations", values: string[]) {
    const next = { ...profile } as Record<string, unknown>;
    if (values.length === 0) delete next[key];
    else next[key] = values;
    onChange(next as NpcProfile);
  }

  function setCustom(fields: Array<{ label: string; value: string }>) {
    const next = { ...profile } as Record<string, unknown>;
    if (fields.length === 0) delete next.customFields;
    else next.customFields = fields;
    onChange(next as NpcProfile);
  }

  function commitPortrait() {
    if (portraitDraft === null) return;
    const trimmed = portraitDraft.trim();
    if (trimmed === "" || /^https:\/\//i.test(trimmed)) {
      setText("portraitUrl", trimmed);
      setPortraitDraft(null);
    }
  }

  return (
    <details className={styles.profile} open>
      <summary className={styles.summary}>
        <User size={14} aria-hidden="true" /> NPC profile
      </summary>
      <div className={styles.body}>
        <div className={styles.top}>
          <div className={styles.portrait}>
            <ExternalImage
              src={profile.portraitUrl}
              alt="NPC portrait"
              className={styles.portraitImage}
              fallback={
                <span className={styles.portraitFallback} role="img" aria-label="No portrait">
                  <User size={28} aria-hidden="true" />
                </span>
              }
            />
          </div>
          <div className={styles.shortFields}>
            <label className={styles.field}>
              <span>Portrait link (https)</span>
              <input
                className={controls.input}
                value={portraitText}
                readOnly={readOnly}
                aria-invalid={portraitInvalid}
                maxLength={500}
                placeholder="https://..."
                onChange={(event) => setPortraitDraft(event.target.value)}
                onBlur={commitPortrait}
                onKeyDown={(event) => {
                  if (event.key === "Enter") commitPortrait();
                }}
              />
              {portraitInvalid ? <span className={styles.invalid}>{PORTRAIT_ERROR}</span> : null}
            </label>
            {SHORT_FIELDS.map((field) => (
              <label key={field.key} className={styles.field}>
                <span>{field.label}</span>
                <input className={controls.input} value={textOf(profile, field.key)} readOnly={readOnly} maxLength={200} onChange={(event) => setText(field.key, event.target.value)} />
              </label>
            ))}
          </div>
        </div>

        <div className={styles.chips}>
          <div className={styles.field}>
            <span>Aliases</span>
            <ChipsEditor label="NPC aliases" values={profile.aliases ?? []} max={20} disabled={readOnly} placeholder="Add an alias" normalize={(raw) => raw.trim().slice(0, 100) || null} onChange={(values) => setList("aliases", values)} />
          </div>
          <div className={styles.field}>
            <span>Affiliations</span>
            <ChipsEditor label="Affiliations" values={profile.affiliations ?? []} max={20} disabled={readOnly} placeholder="Add an affiliation" normalize={(raw) => raw.trim().slice(0, 100) || null} onChange={(values) => setList("affiliations", values)} />
          </div>
        </div>

        <div className={styles.longFields}>
          {LONG_FIELDS.map((field) => (
            <label key={field.key} className={styles.field}>
              <span>
                {field.label}
                {field.gm ? <em className={styles.gmTag}>GM</em> : null}
              </span>
              <textarea className={controls.textarea} rows={2} maxLength={5000} readOnly={readOnly} value={textOf(profile, field.key)} onChange={(event) => setText(field.key, event.target.value)} />
            </label>
          ))}
        </div>

        <div className={styles.custom}>
          <p className={controls.sectionTitle}>Custom fields</p>
          {customFields.map((field, index) => (
            <div key={index} className={styles.customRow}>
              <input className={controls.input} aria-label={`Custom field ${index + 1} label`} placeholder="Label" maxLength={60} readOnly={readOnly} value={field.label} onChange={(event) => setCustom(customFields.map((item, itemIndex) => (itemIndex === index ? { ...item, label: event.target.value } : item)))} />
              <input className={controls.input} aria-label={`Custom field ${index + 1} value`} placeholder="Value" maxLength={1000} readOnly={readOnly} value={field.value} onChange={(event) => setCustom(customFields.map((item, itemIndex) => (itemIndex === index ? { ...item, value: event.target.value } : item)))} />
              {!readOnly ? (
                <button type="button" className={controls.iconButton} aria-label={`Remove custom field ${index + 1}`} onClick={() => setCustom(customFields.filter((_, itemIndex) => itemIndex !== index))}>
                  <Trash2 size={14} aria-hidden="true" />
                </button>
              ) : null}
            </div>
          ))}
          {!readOnly && customFields.length < 30 ? (
            <button type="button" className={controls.textButton} onClick={() => setCustom([...customFields, { label: "", value: "" }])}>
              <Plus size={13} aria-hidden="true" /> Add field
            </button>
          ) : null}
        </div>
      </div>
    </details>
  );
}

export default NpcProfileForm;
