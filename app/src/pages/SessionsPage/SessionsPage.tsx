import {
  CalendarDays,
  Check,
  CircleHelp,
  EyeOff,
  Pencil,
  Play,
  Plus,
  Square,
  X
} from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  dismissSessionRecapReminder,
  listSessionCampaigns,
  runCampaignSessionAction,
  setSessionAvailability,
  setSessionHidden,
  type OwnerSessionRecord,
  type PlayerSessionRecord,
  type SessionAnswer,
  type SessionCampaignSummary,
  type SessionRecord,
  type SessionStatus
} from "../../api";
import { useAppSelector } from "../../store";
import LiveCombatPanel from "./LiveCombatPanel";
import TablePicturePanel from "./TablePicturePanel";
import { EndSessionDialog, RecapDialog, SessionFormDialog } from "./SessionDialogs";
import { formatDuration, formatSessionTime, useSessionTimeZone } from "./sessionFormat";
import { useCampaignSessions } from "./useCampaignSessions";
import styles from "./SessionsPage.module.css";

const STATUS_LABEL: Record<SessionStatus, string> = {
  planned: "Planned",
  live: "Live",
  ended: "Ended",
  cancelled: "Cancelled"
};

const ANSWER_LABEL: Record<SessionAnswer, string> = { yes: "Yes", maybe: "Maybe", no: "No" };

function StatusPill({ status }: { status: SessionStatus }) {
  return (
    <span className={`${styles.pill} ${styles[`pill_${status}`]}`}>{STATUS_LABEL[status]}</span>
  );
}

function AvailabilityBar({
  totals,
  players
}: {
  totals: { yes: number; maybe: number; no: number };
  players: number;
}) {
  const none = Math.max(0, players - totals.yes - totals.maybe - totals.no);
  const total = Math.max(1, totals.yes + totals.maybe + totals.no + none);
  const segments: Array<[string, number]> = [
    ["segYes", totals.yes],
    ["segMaybe", totals.maybe],
    ["segNo", totals.no],
    ["segNone", none]
  ];

  return (
    <div
      className={styles.bar}
      role="img"
      aria-label={`${totals.yes} yes, ${totals.maybe} maybe, ${totals.no} no, ${none} no answer`}
    >
      {segments.map(([key, count]) =>
        count ? (
          <span key={key} className={styles[key]} style={{ width: `${(count * 100) / total}%` }} />
        ) : null
      )}
    </div>
  );
}

function SessionsPage() {
  const user = useAppSelector((state) => state.auth.user);
  const authStatus = useAppSelector((state) => state.auth.status);
  const zone = useSessionTimeZone();
  const [params, setParams] = useSearchParams();
  const [campaigns, setCampaigns] = useState<SessionCampaignSummary[] | null>(null);
  const [campaignError, setCampaignError] = useState(false);
  const wantedCampaign = params.get("campaign");
  const campaign =
    campaigns?.find((entry) => entry.id === wantedCampaign) ?? campaigns?.[0] ?? null;
  const { sessions, loading, error, reload } = useCampaignSessions(campaign?.id ?? null);
  const [formFor, setFormFor] = useState<OwnerSessionRecord | "new" | null>(null);
  const [endFor, setEndFor] = useState<OwnerSessionRecord | null>(null);
  const [recapFor, setRecapFor] = useState<OwnerSessionRecord | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const isOwner = campaign?.role === "owner";

  useEffect(() => {
    if (authStatus !== "authenticated") {
      return;
    }

    listSessionCampaigns({ suppressFailureToast: true })
      .then((result) => setCampaigns(result.campaigns))
      .catch(() => setCampaignError(true));
  }, [authStatus]);

  // Deep link from the bell: ?recap=<sessionId> opens the recap editor.
  const recapId = params.get("recap");

  useEffect(() => {
    if (!recapId || !isOwner) {
      return;
    }

    const target = sessions.find((entry) => entry.id === recapId && entry.viewerRole === "owner");

    if (target) {
      setRecapFor(target as OwnerSessionRecord);
      setParams(
        (current) => {
          const next = new URLSearchParams(current);

          next.delete("recap");

          return next;
        },
        { replace: true }
      );
    }
  }, [recapId, isOwner, sessions, setParams]);

  async function run(action: () => Promise<unknown>) {
    setActionError(null);

    try {
      await action();
      await reload();
    } catch (caught) {
      setActionError(caught instanceof Error ? caught.message : "Something went wrong.");
    }
  }

  if (authStatus !== "authenticated" || !user) {
    return (
      <section className={styles.page}>
        <h1 className={styles.title}>Sessions</h1>
        <p className={styles.muted}>
          <Link to="/login">Log in</Link> to see your sessions.
        </p>
      </section>
    );
  }

  if (campaignError) {
    return (
      <section className={styles.page}>
        <h1 className={styles.title}>Sessions</h1>
        <p className={styles.errorBanner} role="alert">
          Campaigns could not be loaded.
        </p>
      </section>
    );
  }

  if (!campaigns) {
    return (
      <section className={styles.page}>
        <h1 className={styles.title}>Sessions</h1>
        <p className={styles.muted}>Loading...</p>
      </section>
    );
  }

  if (!campaign) {
    return (
      <section className={styles.page}>
        <h1 className={styles.title}>Sessions</h1>
        <div className={styles.card}>
          <p>
            You are not in any campaign yet. Create a campaign in GM tools, or ask your GM to add
            one of your characters to their party.
          </p>
        </div>
      </section>
    );
  }

  const owner = sessions.filter(
    (entry): entry is OwnerSessionRecord => entry.viewerRole === "owner"
  );
  const live = sessions.filter((entry) => entry.status === "live");
  const upcoming = sessions
    .filter((entry) => entry.status === "planned")
    .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
  const past = sessions.filter((entry) => entry.status === "ended" || entry.status === "cancelled");
  const unrecapped = owner.find(
    (entry) => entry.status === "ended" && !entry.recap.trim() && !entry.recapReminderDismissedAt
  );
  const playerCount = owner[0]?.availability.answers.length ?? 0;

  function meta(entry: SessionRecord) {
    return `${formatSessionTime(entry.scheduledAt, zone)} · ${formatDuration(entry.durationMinutes)}`;
  }

  function ownerActions(entry: OwnerSessionRecord) {
    const blocked = live.length > 0;

    return (
      <div className={styles.actions}>
        {entry.status === "planned" ? (
          <>
            <button
              type="button"
              className={styles.primaryButton}
              disabled={blocked}
              title={blocked ? "End the live session first." : undefined}
              onClick={() => run(() => runCampaignSessionAction(campaign!.id, entry.id, "start"))}
            >
              <Play size={15} aria-hidden="true" /> Start session
            </button>
            <button
              type="button"
              className={styles.secondaryButton}
              onClick={() => setFormFor(entry)}
            >
              <Pencil size={15} aria-hidden="true" /> Edit
            </button>
            <button
              type="button"
              className={styles.ghostButton}
              onClick={() => {
                if (window.confirm("Cancel this session? Players keep seeing it as cancelled."))
                  void run(() => runCampaignSessionAction(campaign!.id, entry.id, "cancel"));
              }}
            >
              <X size={15} aria-hidden="true" /> Cancel session
            </button>
          </>
        ) : null}
        {entry.status === "live" ? (
          <>
            <Link
              className={styles.secondaryButton}
              to={`/gm-tools/campaign-manager/${campaign!.id}/live-encounter`}
            >
              Open live tracker
            </Link>
            <button
              type="button"
              className={styles.dangerLineButton}
              onClick={() => setEndFor(entry)}
            >
              <Square size={15} aria-hidden="true" /> End session
            </button>
          </>
        ) : null}
        {entry.status === "ended" ? (
          <button
            type="button"
            className={styles.secondaryButton}
            onClick={() => setRecapFor(entry)}
          >
            <Pencil size={15} aria-hidden="true" /> Edit recap
          </button>
        ) : null}
      </div>
    );
  }

  function playerAnswerButtons(entry: PlayerSessionRecord) {
    const options: Array<[SessionAnswer, typeof Check]> = [
      ["yes", Check],
      ["maybe", CircleHelp],
      ["no", X]
    ];

    return (
      <div className={styles.answerRow} role="group" aria-label="Can you make it?">
        {options.map(([answer, Icon]) => (
          <button
            key={answer}
            type="button"
            aria-pressed={entry.availability.own === answer}
            className={`${styles.answerButton} ${styles[`answer_${answer}`]}`}
            onClick={() => run(() => setSessionAvailability(campaign!.id, entry.id, answer))}
          >
            <Icon size={17} aria-hidden="true" /> {ANSWER_LABEL[answer]}
          </button>
        ))}
      </div>
    );
  }

  function renderCard(entry: SessionRecord) {
    const isPlayerView = entry.viewerRole === "player";
    const needsAnswer = isPlayerView && entry.status === "planned" && !entry.availability.own;

    return (
      <article
        key={entry.id}
        className={`${styles.card} ${entry.status === "live" ? styles.cardLive : ""} ${needsAnswer ? styles.cardNeedsAnswer : ""}`}
      >
        <div className={styles.cardMain}>
          <div className={styles.cardHead}>
            <h3 className={styles.cardTitle}>{entry.title}</h3>
            <StatusPill status={entry.status} />
          </div>
          <p className={styles.muted}>{meta(entry)}</p>
          {entry.status === "planned" ? (
            entry.viewerRole === "owner" ? (
              <>
                <AvailabilityBar totals={entry.availability.totals} players={playerCount} />
                <p className={styles.small}>
                  {entry.availability.totals.yes} yes · {entry.availability.totals.maybe} maybe ·{" "}
                  {entry.availability.totals.no} no
                </p>
                <div className={styles.chips}>
                  {entry.availability.answers.map((answer) => (
                    <span
                      key={answer.userId}
                      className={`${styles.chip} ${styles[`chip_${answer.answer ?? "none"}`]}`}
                    >
                      <b>{answer.nickname}</b>{" "}
                      {answer.answer ? ANSWER_LABEL[answer.answer] : "No answer"}
                    </span>
                  ))}
                </div>
              </>
            ) : (
              <>
                {needsAnswer ? (
                  <p className={styles.needsAnswer}>You have not answered yet</p>
                ) : (
                  <p className={styles.small}>
                    <b>Can you make it?</b>
                  </p>
                )}
                {playerAnswerButtons(entry)}
                <p className={styles.small}>
                  {entry.availability.totals.yes} yes · {entry.availability.totals.maybe} maybe ·{" "}
                  {entry.availability.totals.no} no
                </p>
                <button
                  type="button"
                  className={styles.ghostButton}
                  onClick={() => run(() => setSessionHidden(campaign!.id, entry.id, true))}
                >
                  <EyeOff size={15} aria-hidden="true" /> Hide this session
                </button>
              </>
            )
          ) : null}
          {entry.status === "ended" ? (
            <>
              {entry.viewerRole === "owner" ? (
                <p className={styles.small}>
                  {entry.attendance.attendedUserIds.length} of {entry.attendance.roster.length}{" "}
                  attended
                </p>
              ) : entry.attended !== null ? (
                <p className={styles.small}>
                  {entry.attended ? "You attended" : "You did not attend"}
                </p>
              ) : null}
              {entry.recap ? (
                <p className={styles.recap}>
                  <b>Recap.</b> {entry.recap}
                </p>
              ) : null}
            </>
          ) : null}
          {entry.status === "live" ? (
            <Link className={styles.secondaryButton} to={`/table/${campaign!.id}`}>
              Open table view
            </Link>
          ) : null}
          {entry.status === "live" && entry.viewerRole === "owner" ? (
            <>
              <p className={styles.small}>{entry.availability.answers.length} players</p>
              <LiveCombatPanel campaignId={campaign!.id} sessionId={entry.id} />
              <TablePicturePanel campaignId={campaign!.id} />
            </>
          ) : null}
        </div>
        {entry.viewerRole === "owner" ? ownerActions(entry) : null}
      </article>
    );
  }

  function section(title: string, entries: SessionRecord[], empty?: string) {
    if (entries.length === 0 && !empty) {
      return null;
    }

    return (
      <section className={styles.section}>
        <h2 className={styles.sectionTitle}>{title}</h2>
        {entries.length === 0 ? (
          <p className={styles.muted}>{empty}</p>
        ) : (
          <div className={styles.list}>{entries.map(renderCard)}</div>
        )}
      </section>
    );
  }

  return (
    <section className={styles.page}>
      <header className={styles.pageHead}>
        <div>
          <h1 className={styles.title}>Sessions</h1>
          <p className={styles.muted}>
            Times are shown in {zone}. <Link to="/account">Change this in account settings.</Link>
          </p>
        </div>
        <div className={styles.headActions}>
          {campaigns.length > 1 ? (
            <select
              aria-label="Campaign"
              value={campaign.id}
              onChange={(event) => setParams({ campaign: event.target.value })}
            >
              {campaigns.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.name}
                  {entry.role === "player" ? " (player)" : ""}
                </option>
              ))}
            </select>
          ) : (
            <span className={styles.campaignName}>{campaign.name}</span>
          )}
          {isOwner ? (
            <button
              type="button"
              className={styles.primaryButton}
              onClick={() => setFormFor("new")}
            >
              <Plus size={15} aria-hidden="true" /> New session
            </button>
          ) : null}
        </div>
      </header>
      {actionError ? (
        <p className={styles.errorBanner} role="alert">
          {actionError}
        </p>
      ) : null}
      {error ? (
        <p className={styles.errorBanner} role="alert">
          {error}
        </p>
      ) : null}
      {unrecapped ? (
        <div className={styles.warnBanner}>
          <Pencil size={16} aria-hidden="true" />
          <span>
            <b>{unrecapped.title}</b> has no recap yet. Players see it once the session has ended.
          </span>
          <button
            type="button"
            className={styles.secondaryButton}
            onClick={() => setRecapFor(unrecapped)}
          >
            Write recap
          </button>
          <button
            type="button"
            className={styles.ghostButton}
            onClick={() => run(() => dismissSessionRecapReminder(campaign.id, unrecapped.id))}
          >
            Dismiss
          </button>
        </div>
      ) : null}
      {loading && sessions.length === 0 ? <p className={styles.muted}>Loading...</p> : null}
      {section("Live now", live)}
      {section(
        "Upcoming",
        upcoming,
        loading
          ? undefined
          : isOwner
            ? "No sessions planned. Create one so players can answer."
            : "No sessions planned yet."
      )}
      {section("Past", past)}
      {!loading && sessions.length === 0 && !isOwner ? (
        <p className={styles.muted}>
          <CalendarDays size={15} aria-hidden="true" /> Your GM has not scheduled anything yet.
        </p>
      ) : null}
      {formFor ? (
        <SessionFormDialog
          campaignId={campaign.id}
          campaignName={campaign.name}
          session={formFor === "new" ? null : formFor}
          onClose={() => setFormFor(null)}
          onSaved={() => {
            setFormFor(null);
            void reload();
          }}
        />
      ) : null}
      {endFor ? (
        <EndSessionDialog
          campaignId={campaign.id}
          session={endFor}
          onClose={() => setEndFor(null)}
          onEnded={() => {
            setEndFor(null);
            void reload();
          }}
        />
      ) : null}
      {recapFor ? (
        <RecapDialog
          campaignId={campaign.id}
          session={recapFor}
          onClose={() => setRecapFor(null)}
          onSaved={() => {
            setRecapFor(null);
            void reload();
          }}
        />
      ) : null}
    </section>
  );
}

export default SessionsPage;
