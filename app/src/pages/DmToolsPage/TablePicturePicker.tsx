import { Eye, EyeOff, ImagePlus, Trash2 } from "lucide-react";
import { useId, useState, type FormEvent } from "react";
import {
  hideCampaignTablePicture,
  removeCampaignTablePicture,
  saveCampaignTablePicture,
  showCampaignTablePicture,
  type CampaignDetailRecord
} from "../../api/campaigns";
import ActionButton from "../../components/ActionButton";
import ExternalImage from "../../components/ExternalImage";
import {
  OverlayBody,
  OverlayCloseButton,
  OverlayHeader,
  OverlayHeaderContent,
  OverlaySummary,
  OverlayTitle,
  SheetModal
} from "../../components/Overlay";
import { patchSelectedCampaign, useAppDispatch } from "../../store";
import { getDmToolsApiErrorMessage } from "./dmToolsApiErrors";
import { TABLE_BUILT_IN_PICTURES } from "./tableBuiltInPictures";
import styles from "./TablePicturePicker.module.css";

type TablePicturePickerProps = {
  campaign: Pick<CampaignDetailRecord, "id" | "tablePicture" | "tablePictures">;
  onClose: () => void;
};

type PictureChoice = { id: string; imageUrl: string; isSaved: boolean; title: string };

/** The GM picks a picture to show on every table view of the campaign's party, or hides it again. */
function TablePicturePicker({ campaign, onClose }: TablePicturePickerProps) {
  const titleId = useId();
  const dispatch = useAppDispatch();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [newUrl, setNewUrl] = useState("");
  const [newTitle, setNewTitle] = useState("");
  const shownUrl = campaign.tablePicture?.imageUrl ?? null;
  const choices: PictureChoice[] = [
    ...TABLE_BUILT_IN_PICTURES.map((picture) => ({ ...picture, isSaved: false })),
    ...campaign.tablePictures.map((picture) => ({ ...picture, isSaved: true }))
  ];

  async function run(action: () => ReturnType<typeof hideCampaignTablePicture>, fallback: string) {
    if (busy) {
      return false;
    }

    setBusy(true);
    setError(null);

    try {
      dispatch(patchSelectedCampaign(await action()));

      return true;
    } catch (actionError) {
      setError(getDmToolsApiErrorMessage(actionError, fallback));

      return false;
    } finally {
      setBusy(false);
    }
  }

  function handleShow(choice: PictureChoice) {
    void run(
      () =>
        showCampaignTablePicture(
          campaign.id,
          { caption: choice.title, imageUrl: choice.imageUrl },
          { suppressFailureToast: true }
        ),
      "Unable to show the picture."
    );
  }

  async function handleSave(event: FormEvent) {
    event.preventDefault();

    const saved = await run(
      () =>
        saveCampaignTablePicture(
          campaign.id,
          { imageUrl: newUrl.trim(), title: newTitle.trim() },
          { suppressFailureToast: true }
        ),
      "Unable to save the picture."
    );

    if (saved) {
      setNewUrl("");
      setNewTitle("");
    }
  }

  return (
    <SheetModal titleId={titleId} onClose={onClose} isBusy={busy} busyLabel="Saving" size="medium">
      <OverlayHeader>
        <OverlayHeaderContent>
          <OverlayTitle id={titleId}>Table picture</OverlayTitle>
          <OverlaySummary>
            Show an NPC portrait or handout on the table view. Players see it right away.
          </OverlaySummary>
        </OverlayHeaderContent>
        <OverlayCloseButton label="Close table picture" onClick={onClose} />
      </OverlayHeader>

      <OverlayBody>
        <div className={styles.stack}>
          {shownUrl ? (
            <div className={styles.actions}>
              <ActionButton
                actionType="ERROR"
                fullWidth={false}
                size="sm"
                loading={busy}
                icon={<EyeOff size={16} aria-hidden="true" />}
                onClick={() =>
                  void run(
                    () => hideCampaignTablePicture(campaign.id, { suppressFailureToast: true }),
                    "Unable to hide the picture."
                  )
                }
              >
                Hide from table
              </ActionButton>
            </div>
          ) : (
            <p className={styles.muted}>Nothing is shown on the table right now.</p>
          )}

          <ul className={styles.grid} aria-label="Pictures">
            {choices.map((choice) => {
              const isShown = choice.imageUrl === shownUrl;

              return (
                <li
                  key={`${choice.isSaved}-${choice.id}`}
                  className={styles.card}
                  data-shown={isShown || undefined}
                >
                  <ExternalImage
                    src={choice.imageUrl}
                    alt={choice.title}
                    className={styles.thumb}
                    fallback={<span className={styles.thumbFallback}>No preview</span>}
                  />
                  <h4 className={styles.cardTitle}>{choice.title}</h4>
                  <div className={styles.cardActions}>
                    <ActionButton
                      variant={isShown ? "FILL" : "OUTLINE"}
                      fullWidth={false}
                      size="xs"
                      disabled={busy}
                      icon={<Eye size={14} aria-hidden="true" />}
                      onClick={() => handleShow(choice)}
                    >
                      {isShown ? "Showing" : "Show"}
                    </ActionButton>
                    {choice.isSaved ? (
                      <ActionButton
                        variant="GHOST"
                        fullWidth={false}
                        size="xs"
                        disabled={busy}
                        icon={<Trash2 size={14} aria-hidden="true" />}
                        aria-label={`Remove ${choice.title} from saved pictures`}
                        onClick={() =>
                          void run(
                            () =>
                              removeCampaignTablePicture(campaign.id, choice.id, {
                                suppressFailureToast: true
                              }),
                            "Unable to remove the picture."
                          )
                        }
                      >
                        Remove
                      </ActionButton>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>

          <form className={styles.form} onSubmit={(event) => void handleSave(event)}>
            <h3 className={styles.heading}>Add your own</h3>
            <label className={styles.field}>
              Picture link
              <input
                className={styles.input}
                type="url"
                inputMode="url"
                placeholder="https://example.com/portrait.png"
                maxLength={500}
                required
                value={newUrl}
                onChange={(event) => setNewUrl(event.target.value)}
              />
            </label>
            <label className={styles.field}>
              Title
              <input
                className={styles.input}
                type="text"
                maxLength={60}
                required
                value={newTitle}
                onChange={(event) => setNewTitle(event.target.value)}
              />
            </label>
            <p className={styles.hint}>
              Only https links. Keep the picture on a site you trust: players&apos; browsers load it
              directly.
            </p>
            <div className={styles.actions}>
              <ActionButton
                type="submit"
                variant="OUTLINE"
                fullWidth={false}
                size="sm"
                disabled={busy}
                icon={<ImagePlus size={16} aria-hidden="true" />}
              >
                Save to my pictures
              </ActionButton>
            </div>
          </form>

          {error ? (
            <p className={styles.error} role="alert">
              {error}
            </p>
          ) : null}
        </div>
      </OverlayBody>
    </SheetModal>
  );
}

export default TablePicturePicker;
