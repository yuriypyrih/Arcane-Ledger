import { Maximize2, Minimize2, Shield, Skull, Swords } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ApiRequestFailedError, getTableView, type TableViewData } from "../../api";
import { useAppSelector } from "../../store";
import { useSessionEvents } from "../SessionsPage/sessionEvents";
import {
  getHitPointTone,
  getPackTitle,
  toTableCards,
  toTurnSlots,
  type TableCard
} from "./tableCards";
import styles from "./TablePage.module.css";

const DEFENSES: { label: string; key: keyof TableCard; tone: string }[] = [
  { label: "Vulnerable", key: "vulnerabilities", tone: "vulnerable" },
  { label: "Resist", key: "resistances", tone: "resist" },
  { label: "Immune", key: "immunities", tone: "immune" },
  { label: "Status immune", key: "conditionImmunities", tone: "condition" }
];

function Portrait({ card }: { card: TableCard }) {
  const [failed, setFailed] = useState<string | null>(null);

  return card.imageUrl && failed !== card.imageUrl ? (
    // no-referrer: some hosts refuse hotlinking, and the link should not reveal this page.
    <img
      className={styles.portraitImage}
      src={card.imageUrl}
      alt=""
      referrerPolicy="no-referrer"
      onError={() => setFailed(card.imageUrl)}
    />
  ) : (
    <span className={styles.portraitFallback} aria-hidden="true">
      {card.isAlly ? <Shield size={44} /> : <Swords size={44} />}
    </span>
  );
}

function CombatantCard({ card, compact = false }: { card: TableCard; compact?: boolean }) {
  const hasHitPoints = card.currentHitPoints !== null && card.maxHitPoints !== null;
  const current = card.currentHitPoints ?? 0;
  const max = card.maxHitPoints ?? 1;
  const isDown = hasHitPoints && current <= 0;
  const defenses = DEFENSES.map((defense) => ({
    ...defense,
    values: card[defense.key] as string[]
  })).filter((defense) => defense.values.length > 0);

  return (
    <li
      className={styles.card}
      data-side={card.isAlly ? "player" : "monster"}
      data-compact={compact || undefined}
      data-active={(!compact && card.isActive) || undefined}
      data-down={isDown || undefined}
      aria-current={!compact && card.isActive ? "true" : undefined}
    >
      <div className={styles.portrait}>
        <Portrait card={card} />
        {compact ? null : (
          <span className={styles.orderBadge} aria-label={`Turn order ${card.order}`}>
            {card.order}
          </span>
        )}
        {!compact && card.isActive ? <span className={styles.nowBadge}>Acting now</span> : null}
        {isDown ? (
          <span className={styles.downMark} aria-hidden="true">
            <Skull size={40} />
          </span>
        ) : null}
      </div>
      <div className={styles.cardBody}>
        <h3 className={styles.name}>{card.name}</h3>
        {card.subtitle ? <p className={styles.subtitle}>{card.subtitle}</p> : null}
        <div className={styles.chips}>
          {card.initiative !== null ? <Chip label="Init" value={card.initiative} /> : null}
          {card.ac !== null ? <Chip label="AC" value={card.ac} /> : null}
          {card.passivePerception !== null ? (
            <Chip label="PP" value={card.passivePerception} />
          ) : null}
        </div>
        {hasHitPoints ? (
          <div className={styles.vitals}>
            <p className={styles.hitPoints}>
              {isDown ? "Down" : `${current} / ${max} HP`}
              {card.temporaryHitPoints > 0 ? (
                <span className={styles.temporary}>{` +${card.temporaryHitPoints} temp`}</span>
              ) : null}
            </p>
            <div className={styles.track} aria-hidden="true">
              <span
                className={styles.fill}
                data-tone={getHitPointTone(current, max)}
                style={{ width: `${Math.min(1, Math.max(0, current / Math.max(1, max))) * 100}%` }}
              />
            </div>
          </div>
        ) : card.vitalityLabel ? (
          <p className={styles.vitality} data-label={card.vitalityLabel.toLowerCase()}>
            {card.vitalityLabel}
          </p>
        ) : null}
        {defenses.length > 0 ? (
          <div className={styles.defenses}>
            {defenses.map((defense) => (
              <div key={defense.key} className={styles.tagRow}>
                <span className={styles.tagLabel}>{defense.label}</span>
                {defense.values.map((value) => (
                  <span key={value} className={styles.tag} data-tone={defense.tone}>
                    {value}
                  </span>
                ))}
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </li>
  );
}

function PackBox({ cards }: { cards: TableCard[] }) {
  const first = cards[0]!;
  const isDown = cards.every(
    (card) => card.currentHitPoints !== null && card.currentHitPoints <= 0
  );

  return (
    <li
      className={styles.pack}
      data-side={first.isAlly ? "player" : "monster"}
      data-active={first.isActive || undefined}
      data-down={isDown || undefined}
      aria-current={first.isActive ? "true" : undefined}
    >
      <div className={styles.packHeader}>
        <span className={styles.orderBadgeStatic} aria-label={`Turn order ${first.order}`}>
          {first.order}
        </span>
        <h3 className={styles.packTitle}>{getPackTitle(cards)}</h3>
        <span className={styles.packCount}>×{cards.length}</span>
        {first.initiative !== null ? <Chip label="Init" value={first.initiative} /> : null}
        {first.isActive ? <span className={styles.nowBadgeStatic}>Acting now</span> : null}
      </div>
      <ul className={styles.packMembers}>
        {cards.map((card) => (
          <CombatantCard key={card.id} card={card} compact />
        ))}
      </ul>
    </li>
  );
}

function Chip({ label, value }: { label: string; value: number }) {
  return (
    <span className={styles.chip}>
      <span className={styles.chipLabel}>{label}</span>
      {value}
    </span>
  );
}

/**
 * Read-only view for a projector or a second screen. It shows only what the server sends to every
 * member: creature numbers and defenses appear only where the GM allows players to see them.
 */
function TablePage() {
  const { campaignId = "" } = useParams();
  const authStatus = useAppSelector((state) => state.auth.status);
  const [data, setData] = useState<TableViewData | null>(null);
  const [problem, setProblem] = useState<"missing" | "failed" | null>(null);
  const [failedPicture, setFailedPicture] = useState<string | null>(null);
  const [fullscreen, setFullscreen] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await getTableView(campaignId, { suppressFailureToast: true }));
      setProblem(null);
    } catch (error) {
      setProblem(
        error instanceof ApiRequestFailedError && error.status === 404 ? "missing" : "failed"
      );
    }
  }, [campaignId]);

  const signedIn = authStatus === "authenticated";

  useEffect(() => {
    if (signedIn) {
      void load();
    }
  }, [signedIn, load]);

  useSessionEvents(() => void load(), signedIn);

  useEffect(() => {
    const onChange = () => setFullscreen(Boolean(document.fullscreenElement));

    document.addEventListener("fullscreenchange", onChange);

    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  const tracker = data?.tracker?.status.state === "valid" ? data.tracker : null;
  const cards = useMemo(() => (tracker ? toTableCards(tracker) : []), [tracker]);
  const active = cards.find((card) => card.isActive);
  const next = active ? cards[(cards.indexOf(active) + 1) % cards.length] : undefined;

  function toggleFullscreen() {
    if (document.fullscreenElement) {
      void document.exitFullscreen();
    } else {
      void document.documentElement.requestFullscreen?.().catch(() => undefined);
    }
  }

  if (authStatus === "unknown") {
    return (
      <main className={styles.screen}>
        <p className={styles.message}>Loading…</p>
      </main>
    );
  }

  if (!signedIn) {
    return (
      <main className={styles.screen}>
        <p className={styles.message}>
          <Link to="/login">Log in</Link> to open the table view.
        </p>
      </main>
    );
  }

  if (problem === "missing") {
    return (
      <main className={styles.screen}>
        <p className={styles.message}>This table view is not available to you.</p>
      </main>
    );
  }

  if (!data) {
    return (
      <main className={styles.screen}>
        <p className={styles.message}>
          {problem === "failed" ? "The table view could not be loaded." : "Gathering the party…"}
        </p>
      </main>
    );
  }

  const picture = data.picture;
  const pictureFailed = picture !== null && failedPicture === picture.url;

  return (
    <main className={styles.screen}>
      <header className={styles.header}>
        <div className={styles.titleBlock}>
          <h1 className={styles.title}>{tracker?.preparedEncounterName ?? data.campaign.name}</h1>
          <p className={styles.sub}>
            {data.campaign.name}
            {data.session ? ` · ${data.session.title}` : ""}
          </p>
        </div>
        <div className={styles.headerRight}>
          {active ? (
            <div className={styles.turnStrip} aria-live="polite">
              <span>
                <small>Now</small>
                {active.name}
              </span>
              {next && next.id !== active.id ? (
                <span>
                  <small>Next</small>
                  {next.name}
                </span>
              ) : null}
            </div>
          ) : null}
          {tracker ? (
            <div className={styles.round}>
              <small>Round</small>
              <b>{tracker.roundNumber}</b>
            </div>
          ) : null}
          <button
            type="button"
            className={styles.iconButton}
            onClick={toggleFullscreen}
            aria-label={fullscreen ? "Exit full screen" : "Full screen"}
          >
            {fullscreen ? (
              <Minimize2 size={18} aria-hidden="true" />
            ) : (
              <Maximize2 size={18} aria-hidden="true" />
            )}
          </button>
        </div>
      </header>

      {picture ? (
        <div
          className={styles.pictureOverlay}
          role="img"
          aria-label={picture.title || "Picture shown by the GM"}
        >
          {pictureFailed ? (
            <p className={styles.message}>The picture could not be loaded from {picture.host}.</p>
          ) : (
            <img
              key={picture.url}
              className={styles.pictureImage}
              src={picture.url}
              alt=""
              referrerPolicy="no-referrer"
              onError={() => setFailedPicture(picture.url)}
            />
          )}
          {picture.title && !pictureFailed ? (
            <p className={styles.pictureCaption}>{picture.title}</p>
          ) : null}
        </div>
      ) : null}

      <p className={styles.srOnly} role="status" aria-live="polite">
        {tracker && active ? `Round ${tracker.roundNumber}. ${active.name}'s turn.` : ""}
      </p>

      {!tracker ? (
        <p className={styles.message}>
          No encounter in progress. This screen updates the moment combat begins.
        </p>
      ) : cards.length === 0 ? (
        <p className={styles.message}>Waiting for initiative…</p>
      ) : (
        <ol className={styles.cards} aria-label="Initiative order">
          {toTurnSlots(cards).map((slot) =>
            slot.type === "single" ? (
              <CombatantCard key={slot.card.id} card={slot.card} />
            ) : (
              <PackBox key={slot.cards.map((card) => card.id).join("+")} cards={slot.cards} />
            )
          )}
        </ol>
      )}
    </main>
  );
}

export default TablePage;
