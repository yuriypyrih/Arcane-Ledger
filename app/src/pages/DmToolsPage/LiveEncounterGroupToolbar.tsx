import { Link2, Unlink, Wand2 } from "lucide-react";
import ActionButton from "../../components/ActionButton";
import styles from "./DmToolsPage.module.css";

type LiveEncounterGroupToolbarProps = {
  /** Sets of two or more unpacked creatures of the same kind that "Group same type" would pack. */
  groupableTypeCount: number;
  selectedCount: number;
  /** At least one chosen creature is already in a pack. */
  selectionHasPack: boolean;
  onClear: () => void;
  onGroup: () => void;
  onGroupSameType: () => void;
  onUngroup: () => void;
};

/** Shown while group mode is on: choose creatures, then pack or unpack them in one step. */
function LiveEncounterGroupToolbar({
  groupableTypeCount,
  selectedCount,
  selectionHasPack,
  onClear,
  onGroup,
  onGroupSameType,
  onUngroup
}: LiveEncounterGroupToolbarProps) {
  return (
    <div className={styles.liveTrackerGroupToolbar} role="group" aria-label="Group creatures">
      <p className={styles.liveTrackerGroupHint} aria-live="polite">
        {selectedCount === 0
          ? "Tick the creatures that should share one turn."
          : `${selectedCount} selected`}
      </p>
      <div className={styles.liveTrackerGroupActions}>
        <ActionButton
          size="xs"
          fullWidth={false}
          icon={<Link2 size={14} aria-hidden="true" />}
          disabled={selectedCount < 2}
          onClick={onGroup}
        >
          Group selected
        </ActionButton>
        <ActionButton
          size="xs"
          variant="OUTLINE"
          fullWidth={false}
          icon={<Unlink size={14} aria-hidden="true" />}
          disabled={!selectionHasPack}
          onClick={onUngroup}
        >
          Ungroup
        </ActionButton>
        <ActionButton
          size="xs"
          variant="OUTLINE"
          fullWidth={false}
          icon={<Wand2 size={14} aria-hidden="true" />}
          disabled={groupableTypeCount === 0}
          title="Pack every set of identical creatures, for example all the goblins"
          onClick={onGroupSameType}
        >
          {groupableTypeCount > 1
            ? `Group same type (${groupableTypeCount} kinds)`
            : "Group same type"}
        </ActionButton>
        {selectedCount > 0 ? (
          <ActionButton size="xs" variant="GHOST" fullWidth={false} onClick={onClear}>
            Clear
          </ActionButton>
        ) : null}
      </div>
    </div>
  );
}

export default LiveEncounterGroupToolbar;
