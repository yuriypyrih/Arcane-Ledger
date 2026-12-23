import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  approveAllInitiative,
  approveInitiative,
  getInitiativeBoard,
  requestInitiative,
  startSessionEncounter,
  type InitiativeBoard
} from "../../api";
import { getCampaign } from "../../api/campaigns";
import { useSessionEvents } from "./sessionEvents";
import styles from "./SessionsPage.module.css";

type Props = { campaignId: string; sessionId: string };

const STATUS_TEXT = {
  requested: "Waiting for roll",
  submitted: "Needs approval",
  approved: "Approved"
} as const;

/** GM controls for the live encounter, shown on the live session card. */
function LiveCombatPanel({ campaignId, sessionId }: Props) {
  const [board, setBoard] = useState<InitiativeBoard | null>(null);
  const [encounters, setEncounters] = useState<Array<{ id: string; name: string }>>([]);
  const [chosen, setChosen] = useState("");
  const [ask, setAsk] = useState(true);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setBoard(await getInitiativeBoard(campaignId, { suppressFailureToast: true }));
    } catch {
      setError("Combat state could not be loaded.");
    }
  }, [campaignId]);

  useEffect(() => {
    void load();
    void getCampaign(campaignId, { suppressFailureToast: true })
      .then(({ campaign }) => {
        const list = campaign.preparedEncounters.map((entry) => ({
          id: entry.id,
          name: entry.name
        }));

        setEncounters(list);
        setChosen((current) => current || list[0]?.id || "");
      })
      .catch(() => undefined);
  }, [campaignId, load]);

  useSessionEvents(() => void load());

  async function run(action: () => Promise<InitiativeBoard>) {
    setBusy(true);
    setError(null);

    try {
      setBoard(await action());
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  if (!board) {
    return null;
  }

  if (!board.active) {
    return (
      <div className={styles.combatPanel}>
        <h4 className={styles.combatTitle}>Combat</h4>
        {encounters.length === 0 ? (
          <p className={styles.small}>
            No prepared encounters yet. Prepare one in the campaign manager, then start it here.
          </p>
        ) : (
          <div className={styles.combatRow}>
            <select
              aria-label="Prepared encounter"
              value={chosen}
              onChange={(event) => setChosen(event.target.value)}
            >
              {encounters.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.name}
                </option>
              ))}
            </select>
            <label className={styles.inlineCheck}>
              <input
                type="checkbox"
                checked={ask}
                onChange={(event) => setAsk(event.target.checked)}
              />{" "}
              Ask players to roll initiative
            </label>
            <button
              type="button"
              className={styles.primaryButton}
              disabled={busy || !chosen}
              onClick={() =>
                run(() =>
                  startSessionEncounter(campaignId, sessionId, {
                    preparedEncounterId: chosen,
                    requestInitiative: ask
                  })
                )
              }
            >
              Start encounter
            </button>
          </div>
        )}
        {error ? (
          <p className={styles.errorBanner} role="alert">
            {error}
          </p>
        ) : null}
      </div>
    );
  }

  const waiting = board.requests.some((entry) => entry.status === "submitted");

  return (
    <div className={styles.combatPanel}>
      <div className={styles.combatHead}>
        <h4 className={styles.combatTitle}>Combat · Round {board.round}</h4>
        <Link
          className={styles.secondaryButton}
          to={`/gm-tools/campaign-manager/${campaignId}/live-encounter`}
        >
          Open live tracker
        </Link>
      </div>
      {board.requests.length === 0 ? (
        <p className={styles.small}>No initiative requested.</p>
      ) : (
        <ul className={styles.initiativeList}>
          {board.requests.map((entry) => (
            <li key={entry.characterId} className={styles.initiativeItem}>
              <span className={styles.initiativeName}>
                <b>{entry.characterName}</b> <span className={styles.muted}>{entry.nickname}</span>
              </span>
              <span
                className={`${styles.chip} ${entry.status === "approved" ? styles.chip_yes : entry.status === "submitted" ? styles.chip_maybe : styles.chip_none}`}
              >
                {STATUS_TEXT[entry.status]}
              </span>
              <input
                className={styles.totalInput}
                aria-label={`Initiative for ${entry.characterName}`}
                inputMode="numeric"
                value={
                  edits[entry.characterId] ?? (entry.total === null ? "" : String(entry.total))
                }
                placeholder="-"
                disabled={entry.status === "approved"}
                onChange={(event) =>
                  setEdits((current) => ({ ...current, [entry.characterId]: event.target.value }))
                }
              />
              {entry.status !== "approved" ? (
                <button
                  type="button"
                  className={styles.secondaryButton}
                  disabled={
                    busy ||
                    (entry.status === "requested" && !(edits[entry.characterId] ?? "").trim())
                  }
                  onClick={() => {
                    const typed = (edits[entry.characterId] ?? "").trim();

                    void run(() =>
                      approveInitiative(
                        campaignId,
                        entry.characterId,
                        typed ? Number(typed) : undefined
                      )
                    );
                  }}
                >
                  Approve
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      <div className={styles.combatRow}>
        {waiting ? (
          <button
            type="button"
            className={styles.primaryButton}
            disabled={busy}
            onClick={() => run(() => approveAllInitiative(campaignId))}
          >
            Approve all rolls
          </button>
        ) : null}
        <button
          type="button"
          className={styles.secondaryButton}
          disabled={busy}
          onClick={() => run(() => requestInitiative(campaignId))}
        >
          Ask for missing rolls
        </button>
      </div>
      <p className={styles.small}>
        Approved totals are listed highest first. Set the order in the live tracker.
      </p>
      {error ? (
        <p className={styles.errorBanner} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export default LiveCombatPanel;
