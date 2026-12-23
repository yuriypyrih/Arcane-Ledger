import { Dices, Swords } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { submitInitiative } from "../api";
import { useSessionEvents } from "../pages/SessionsPage/sessionEvents";
import { useAppSelector } from "../store";
import { clearMyCombat, refreshMyCombat, useMyCombat } from "./combatStore";
import styles from "./LiveCombatOverlay.module.css";

// Loaded on demand: the character storage module pulls in the whole codex, which must stay
// out of the main bundle that every page downloads.
async function findLocalSheetId(remoteCharacterId: string): Promise<number | null> {
  const { loadCharacters } = await import("../pages/CharactersPage/storage");
  const match = loadCharacters().find(
    (character) => character.storageMetadata?.sync?.remoteId === remoteCharacterId
  );

  return match ? match.id : null;
}

/**
 * Shows on every page: a prompt to roll initiative when the GM asked for it, and a banner when
 * it becomes the player's turn. Both come from `/sessions/combat`, refetched on server hints.
 */
function LiveCombatOverlay() {
  const navigate = useNavigate();
  const onCharacterSheet = /^\/characters\/(?!new(?:\/|$))[^/]+/.test(useLocation().pathname);
  const authStatus = useAppSelector((state) => state.auth.status);
  const sessionVerified = useAppSelector((state) => state.auth.sessionVerified);
  const enabled = authStatus === "authenticated" && sessionVerified;
  const { prompts, yourTurn } = useMyCombat();
  const [manualTotal, setManualTotal] = useState("");
  const [promptError, setPromptError] = useState<string | null>(null);
  const [dismissedTurn, setDismissedTurn] = useState<string | null>(null);
  const announcedTurn = useRef<string | null>(null);

  useEffect(() => {
    if (enabled) {
      void refreshMyCombat();
    } else {
      clearMyCombat();
    }
  }, [enabled]);

  useSessionEvents(() => void refreshMyCombat(), enabled);

  // A character sheet shows its own roll prompt, so this one would be a second pop-up.
  const prompt = onCharacterSheet ? null : (prompts[0] ?? null);
  const turn = yourTurn[0] ?? null;
  const turnKey = useMemo(
    () => (turn ? `${turn.campaignId}:${turn.characterId}:${turn.round}` : null),
    [turn]
  );

  // One short vibration per new turn, on phones that support it.
  useEffect(() => {
    if (turnKey && announcedTurn.current !== turnKey) {
      announcedTurn.current = turnKey;
      setDismissedTurn(null);

      try {
        navigator.vibrate?.(200);
      } catch {
        // Vibration is a bonus. Some browsers block it.
      }
    }

    if (!turnKey) {
      announcedTurn.current = null;
    }
  }, [turnKey]);

  if (!enabled) {
    return null;
  }

  async function openSheet() {
    if (!prompt) {
      return;
    }

    const localId = await findLocalSheetId(prompt.characterId);

    if (localId === null) {
      setPromptError("This character is not on this device yet. Open the Characters page first.");

      return;
    }

    setPromptError(null);
    navigate(`/characters/${localId}`);
  }

  async function sendManualTotal() {
    if (!prompt) {
      return;
    }

    const total = Number(manualTotal);

    if (!manualTotal.trim() || !Number.isInteger(total)) {
      setPromptError("Enter your initiative as a whole number.");

      return;
    }

    try {
      await submitInitiative(prompt.campaignId, prompt.characterId, total, {
        suppressFailureToast: true
      });
      setManualTotal("");
      setPromptError(null);
      await refreshMyCombat();
    } catch {
      setPromptError("That number could not be sent. Check it is between -20 and 100.");
    }
  }

  return (
    <>
      {turn && turnKey !== dismissedTurn ? (
        <div className={styles.turnBanner} role="status" aria-live="polite">
          <Swords size={22} aria-hidden="true" />
          <div className={styles.turnText}>
            <strong>Your turn, {turn.characterName}</strong>
            <span>
              {turn.campaignName} · Round {turn.round}
            </span>
          </div>
          <button
            type="button"
            className={styles.turnDismiss}
            onClick={() => setDismissedTurn(turnKey)}
          >
            Got it
          </button>
        </div>
      ) : null}
      {prompt ? (
        <div className={styles.promptSheet} role="dialog" aria-label="Roll initiative">
          <span className={styles.promptTag}>Combat started</span>
          <h2 className={styles.promptTitle}>Roll initiative</h2>
          <p className={styles.promptText}>
            {prompt.campaignName} started an encounter. Roll for <b>{prompt.characterName}</b>. Roll
            Initiative on the character sheet, and your result goes straight into the initiative order.
            {prompts.length > 1 ? ` (${prompts.length} characters waiting)` : ""}
          </p>
          <button type="button" className={styles.primary} onClick={() => void openSheet()}>
            <Dices size={18} aria-hidden="true" /> Open character sheet
          </button>
          <div className={styles.manualRow}>
            <label className={styles.manualLabel}>
              Rolled physical dice?
              <input
                inputMode="numeric"
                value={manualTotal}
                placeholder="Total"
                onChange={(event) => setManualTotal(event.target.value)}
              />
            </label>
            <button
              type="button"
              className={styles.secondary}
              onClick={() => void sendManualTotal()}
            >
              Send
            </button>
          </div>
          {promptError ? (
            <p className={styles.promptError} role="alert">
              {promptError}
            </p>
          ) : null}
        </div>
      ) : null}
    </>
  );
}

export default LiveCombatOverlay;
