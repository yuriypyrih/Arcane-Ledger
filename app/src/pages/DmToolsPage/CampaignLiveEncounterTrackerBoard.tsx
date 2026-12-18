import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy
} from "@dnd-kit/sortable";
import {
  ChevronsLeft,
  ChevronsRight,
  Dices,
  Link2,
  ListPlus,
  Skull,
  Swords,
  Users
} from "lucide-react";
import { useEffect, useState } from "react";
import ActionButton from "../../components/ActionButton";
import type {
  CampaignLiveEncounterTrackerCreatureRecord,
  CampaignLiveEncounterTrackerParticipantRecord,
  CampaignLiveEncounterTrackerPartyParticipantRecord,
  CampaignLiveEncounterTrackerRecord
} from "../../api/campaigns";
import {
  CampaignLiveEncounterTrackerParticipantCard,
  CampaignLiveEncounterTrackerSortableParticipantCard
} from "./CampaignLiveEncounterTrackerParticipantCard";
import DmToolsEditButton from "./DmToolsEditButton";
import LiveEncounterGroupToolbar from "./LiveEncounterGroupToolbar";
import {
  addAllCreaturesToInitiative,
  countGroupableTypes,
  getInitiativeSlotInfo,
  groupParticipants,
  groupSameType,
  leaveGroup,
  normalizeInitiativeGroups,
  resolveInitiativeRequest,
  rollCreatureInitiatives,
  setParticipantInitiative,
  ungroupParticipants,
  type InitiativeSlotInfo
} from "./liveEncounterInitiative";
import type { LiveEncounterTrackerListKey } from "./liveEncounterTrackerUtils";
import styles from "./DmToolsPage.module.css";

type CampaignLiveEncounterTrackerBoardProps = {
  onChange: (tracker: CampaignLiveEncounterTrackerRecord) => void;
  onDamageCreature?: (creatureId: string, amount: number) => void;
  onEditEncounterCreatures?: () => void;
  onInspectParticipant: (participant: CampaignLiveEncounterTrackerParticipantRecord) => void;
  readOnly?: boolean;
  tracker: CampaignLiveEncounterTrackerRecord;
};

const SOURCE_COLLAPSED_KEY = "arcane-ledger.tracker-source-collapsed";

function readSourceCollapsed() {
  try {
    return window.localStorage.getItem(SOURCE_COLLAPSED_KEY) === "true";
  } catch {
    return false;
  }
}

function storeSourceCollapsed(value: boolean) {
  try {
    window.localStorage.setItem(SOURCE_COLLAPSED_KEY, String(value));
  } catch {
    // The choice then lasts only for this visit.
  }
}

type TrackerListProps = {
  activeParticipantId: string | null;
  icon: JSX.Element;
  headerAction?: JSX.Element;
  listKey: LiveEncounterTrackerListKey;
  onInspectParticipant: (participant: CampaignLiveEncounterTrackerParticipantRecord) => void;
  onSelectActiveParticipant: (participantId: string) => void;
  onDamageCreature?: (creatureId: string, amount: number) => void;
  onResolveInitiativeRequest?: (participantId: string, approve: boolean) => void;
  onChangeInitiative?: (participantId: string, initiative: number | null) => void;
  onToggleGroup?: (participant: CampaignLiveEncounterTrackerParticipantRecord) => void;
  groupMode?: boolean;
  groupToolbar?: JSX.Element | null;
  onToggleSelect?: (participantId: string) => void;
  selectedIds?: string[];
  slotInfo?: Map<string, InitiativeSlotInfo>;
  onToggleInitiative: (participant: CampaignLiveEncounterTrackerParticipantRecord) => void;
  participants: CampaignLiveEncounterTrackerParticipantRecord[];
  readOnly?: boolean;
  title: string;
};

function getSourceListKey(
  participant: CampaignLiveEncounterTrackerParticipantRecord
): Exclude<LiveEncounterTrackerListKey, "initiativeOrder"> {
  return participant.kind === "creature" ? "creatures" : "partyMembers";
}

function moveParticipantIntoInitiative(
  tracker: CampaignLiveEncounterTrackerRecord,
  participant: CampaignLiveEncounterTrackerParticipantRecord
): CampaignLiveEncounterTrackerRecord {
  if (tracker.initiativeOrder.some((entry) => entry.participantId === participant.participantId)) {
    return tracker;
  }

  if (participant.kind !== "creature") {
    return {
      ...tracker,
      partyMembers: tracker.partyMembers.filter(
        (entry) => entry.participantId !== participant.participantId
      ),
      initiativeOrder: [...tracker.initiativeOrder, participant]
    };
  }

  return {
    ...tracker,
    creatures: tracker.creatures.filter(
      (entry) => entry.participantId !== participant.participantId
    ),
    initiativeOrder: [...tracker.initiativeOrder, participant]
  };
}

function returnParticipantToSourceList(
  tracker: CampaignLiveEncounterTrackerRecord,
  participant: CampaignLiveEncounterTrackerParticipantRecord
): CampaignLiveEncounterTrackerRecord {
  const sourceListKey = getSourceListKey(participant);
  // Leaving initiative also leaves its pack; a pack down to one creature dissolves.
  const nextInitiativeOrder = normalizeInitiativeGroups(
    tracker.initiativeOrder.filter((entry) => entry.participantId !== participant.participantId)
  );
  const returnedParticipant = { ...participant, groupId: null };
  const activeParticipantId =
    tracker.activeParticipantId === participant.participantId ? null : tracker.activeParticipantId;

  if (sourceListKey === "partyMembers") {
    return {
      ...tracker,
      activeParticipantId,
      initiativeOrder: nextInitiativeOrder,
      partyMembers: [
        ...tracker.partyMembers,
        returnedParticipant as CampaignLiveEncounterTrackerPartyParticipantRecord
      ]
    };
  }

  return {
    ...tracker,
    activeParticipantId,
    creatures: [
      ...tracker.creatures,
      returnedParticipant as CampaignLiveEncounterTrackerCreatureRecord
    ],
    initiativeOrder: nextInitiativeOrder
  };
}

function toggleParticipantInitiativePlacement(
  tracker: CampaignLiveEncounterTrackerRecord,
  participant: CampaignLiveEncounterTrackerParticipantRecord
): CampaignLiveEncounterTrackerRecord {
  const isInInitiative = tracker.initiativeOrder.some(
    (entry) => entry.participantId === participant.participantId
  );

  return isInInitiative
    ? returnParticipantToSourceList(tracker, participant)
    : moveParticipantIntoInitiative(tracker, participant);
}

function TrackerList({
  activeParticipantId,
  groupMode = false,
  groupToolbar,
  headerAction,
  icon,
  listKey,
  onInspectParticipant,
  onChangeInitiative,
  onDamageCreature,
  onResolveInitiativeRequest,
  onSelectActiveParticipant,
  onToggleGroup,
  onToggleInitiative,
  onToggleSelect,
  participants,
  readOnly = false,
  selectedIds = [],
  slotInfo,
  title
}: TrackerListProps) {
  const isInitiativeList = listKey === "initiativeOrder";
  const shouldUseSortableCards = isInitiativeList && !readOnly;

  return (
    <section
      className={styles.liveTrackerDropList}
      aria-labelledby={`live-tracker-${listKey}-title`}
    >
      <div className={styles.liveTrackerListHeader}>
        <h3 id={`live-tracker-${listKey}-title`}>
          {icon}
          <span>{title}</span>
        </h3>
        {headerAction}
      </div>
      {groupToolbar}

      <div
        className={[
          styles.liveTrackerParticipantList,
          isInitiativeList ? styles.liveTrackerInitiativeParticipantList : null
        ]
          .filter(Boolean)
          .join(" ")}
      >
        {participants.length > 0 ? (
          shouldUseSortableCards ? (
            <SortableContext
              items={participants.map((participant) => participant.participantId)}
              strategy={verticalListSortingStrategy}
            >
              {participants.map((participant, participantIndex) => (
                <CampaignLiveEncounterTrackerSortableParticipantCard
                  key={participant.participantId}
                  activeParticipantId={activeParticipantId}
                  groupMode={groupMode}
                  groupPosition={slotInfo?.get(participant.participantId)?.groupPosition}
                  initiativeOrderNumber={
                    slotInfo?.get(participant.participantId)?.slotNumber ?? participantIndex + 1
                  }
                  isActiveSlot={slotInfo?.get(participant.participantId)?.isActive}
                  isSelected={selectedIds.includes(participant.participantId)}
                  listKey={listKey}
                  onChangeInitiative={onChangeInitiative}
                  onDamageCreature={onDamageCreature}
                  onResolveInitiativeRequest={onResolveInitiativeRequest}
                  onToggleGroup={onToggleGroup}
                  onToggleSelect={onToggleSelect}
                  onInspect={onInspectParticipant}
                  onSelectActiveParticipant={onSelectActiveParticipant}
                  onToggleInitiative={onToggleInitiative}
                  participant={participant}
                />
              ))}
            </SortableContext>
          ) : isInitiativeList && readOnly ? (
            participants.map((participant, participantIndex) => (
              <CampaignLiveEncounterTrackerParticipantCard
                key={participant.participantId}
                activeParticipantId={activeParticipantId}
                groupPosition={slotInfo?.get(participant.participantId)?.groupPosition}
                initiativeOrderNumber={
                  slotInfo?.get(participant.participantId)?.slotNumber ?? participantIndex + 1
                }
                isActiveSlot={slotInfo?.get(participant.participantId)?.isActive}
                listKey={listKey}
                onInspect={onInspectParticipant}
                participant={participant}
                readOnly
              />
            ))
          ) : (
            participants.map((participant) => (
              <CampaignLiveEncounterTrackerParticipantCard
                key={participant.participantId}
                activeParticipantId={activeParticipantId}
                listKey={listKey}
                onInspect={onInspectParticipant}
                onSelectActiveParticipant={onSelectActiveParticipant}
                onToggleInitiative={onToggleInitiative}
                participant={participant}
                readOnly={readOnly}
              />
            ))
          )
        ) : (
          <p className={styles.liveTrackerEmptyListState}>Empty</p>
        )}
      </div>
    </section>
  );
}

function CampaignLiveEncounterTrackerBoard({
  onChange,
  onDamageCreature,
  onEditEncounterCreatures,
  onInspectParticipant,
  readOnly = false,
  tracker
}: CampaignLiveEncounterTrackerBoardProps) {
  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 6
      }
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates
    })
  );

  const [isSourceCollapsed, setIsSourceCollapsed] = useState(readSourceCollapsed);
  const [isGroupMode, setIsGroupMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // A creature that left the order (or became unavailable) cannot stay ticked.
  useEffect(() => {
    setSelectedIds((current) => {
      const stillThere = current.filter((id) =>
        tracker.initiativeOrder.some(
          (participant) => participant.participantId === id && participant.kind === "creature"
        )
      );

      return stillThere.length === current.length ? current : stillThere;
    });
  }, [tracker.initiativeOrder]);

  function handleToggleSourceCollapsed() {
    setIsSourceCollapsed((current) => {
      storeSourceCollapsed(!current);

      return !current;
    });
  }

  function handleToggleGroupMode() {
    setIsGroupMode((current) => !current);
    setSelectedIds([]);
  }

  function handleDragEnd(event: DragEndEvent) {
    if (readOnly) {
      return;
    }

    const activeParticipantId = String(event.active.id);
    const overParticipantId = event.over ? String(event.over.id) : null;

    if (!overParticipantId || activeParticipantId === overParticipantId) {
      return;
    }

    const activeIndex = tracker.initiativeOrder.findIndex(
      (participant) => participant.participantId === activeParticipantId
    );
    const overIndex = tracker.initiativeOrder.findIndex(
      (participant) => participant.participantId === overParticipantId
    );

    if (activeIndex < 0 || overIndex < 0 || activeIndex === overIndex) {
      return;
    }

    onChange({
      ...tracker,
      initiativeOrder: normalizeInitiativeGroups(
        arrayMove(tracker.initiativeOrder, activeIndex, overIndex)
      )
    });
  }

  function handleSelectActiveParticipant(participantId: string) {
    if (readOnly) {
      return;
    }

    onChange({
      ...tracker,
      activeParticipantId: participantId
    });
  }

  function handleToggleInitiative(participant: CampaignLiveEncounterTrackerParticipantRecord) {
    if (readOnly) {
      return;
    }

    const nextTracker = toggleParticipantInitiativePlacement(tracker, participant);

    if (nextTracker !== tracker) {
      onChange(nextTracker);
    }
  }

  function handleLeavePack(participant: CampaignLiveEncounterTrackerParticipantRecord) {
    onChange(leaveGroup(tracker, participant.participantId));
  }

  function handleToggleSelect(participantId: string) {
    setSelectedIds((current) =>
      current.includes(participantId)
        ? current.filter((id) => id !== participantId)
        : [...current, participantId]
    );
  }

  function handleGroupSelected() {
    onChange(groupParticipants(tracker, selectedIds));
    setSelectedIds([]);
  }

  function handleUngroupSelected() {
    onChange(ungroupParticipants(tracker, selectedIds));
    setSelectedIds([]);
  }

  function handleGroupSameType() {
    onChange(groupSameType(tracker));
    setSelectedIds([]);
  }

  function handleResolveInitiativeRequest(participantId: string, approve: boolean) {
    onChange(resolveInitiativeRequest(tracker, participantId, approve));
  }

  function handleChangeInitiative(participantId: string, initiative: number | null) {
    onChange(setParticipantInitiative(tracker, participantId, initiative));
  }

  const slotInfo = getInitiativeSlotInfo(tracker.initiativeOrder, tracker.activeParticipantId);
  // "Roll creatures" only touches creatures already in the order; the ones waiting stay in their list.
  const hasUnrolledCreatures = tracker.initiativeOrder.some(
    (participant) => participant.kind === "creature" && participant.initiative == null
  );

  function handleAddAllCreatures() {
    onChange(addAllCreaturesToInitiative(tracker));
  }

  function handleRollCreatures() {
    onChange(rollCreatureInitiatives(tracker));
  }

  return (
    <div
      className={[styles.liveTrackerLayout, isSourceCollapsed ? styles.liveTrackerLayoutRail : null]
        .filter(Boolean)
        .join(" ")}
    >
      {isSourceCollapsed ? (
        <nav className={styles.liveTrackerRail} aria-label="Party and creatures">
          <button
            type="button"
            className={styles.liveTrackerRailButton}
            aria-label="Show party members and encounter creatures"
            title="Show party members and encounter creatures"
            onClick={handleToggleSourceCollapsed}
          >
            <ChevronsRight size={18} aria-hidden="true" />
          </button>
          <button
            type="button"
            className={styles.liveTrackerRailButton}
            aria-label={`Party members, ${tracker.partyMembers.length} waiting. Show the lists`}
            title={`Party members (${tracker.partyMembers.length} waiting)`}
            onClick={handleToggleSourceCollapsed}
          >
            <Users size={18} aria-hidden="true" />
            <span className={styles.liveTrackerListCount}>{tracker.partyMembers.length}</span>
          </button>
          <button
            type="button"
            className={styles.liveTrackerRailButton}
            aria-label={`Encounter creatures, ${tracker.creatures.length} waiting. Show the lists`}
            title={`Encounter creatures (${tracker.creatures.length} waiting)`}
            onClick={handleToggleSourceCollapsed}
          >
            <Skull size={18} aria-hidden="true" />
            <span className={styles.liveTrackerListCount}>{tracker.creatures.length}</span>
          </button>
        </nav>
      ) : (
        <div className={styles.liveTrackerSourceColumn}>
          <div className={styles.liveTrackerSourceToolbar}>
            <ActionButton
              variant="GHOST"
              size="xs"
              fullWidth={false}
              icon={<ChevronsLeft size={14} aria-hidden="true" />}
              title="Fold these lists to the side"
              onClick={handleToggleSourceCollapsed}
            >
              Fold to side
            </ActionButton>
          </div>
          <TrackerList
            activeParticipantId={tracker.activeParticipantId}
            icon={<Users size={16} aria-hidden="true" />}
            listKey="partyMembers"
            onInspectParticipant={onInspectParticipant}
            onSelectActiveParticipant={handleSelectActiveParticipant}
            onToggleInitiative={handleToggleInitiative}
            participants={tracker.partyMembers}
            readOnly={readOnly}
            title="Party Members"
          />
          <TrackerList
            activeParticipantId={tracker.activeParticipantId}
            headerAction={
              <div className={styles.liveTrackerListHeaderActions}>
                {readOnly || tracker.creatures.length === 0 ? null : (
                  <ActionButton
                    variant="OUTLINE"
                    size="xs"
                    fullWidth={false}
                    icon={<ListPlus size={14} aria-hidden="true" />}
                    title="Bring every waiting creature into the initiative order"
                    onClick={handleAddAllCreatures}
                  >
                    Add all
                  </ActionButton>
                )}
                {onEditEncounterCreatures ? (
                  <DmToolsEditButton onClick={onEditEncounterCreatures}>Edit</DmToolsEditButton>
                ) : null}
              </div>
            }
            icon={<Skull size={16} aria-hidden="true" />}
            listKey="creatures"
            onInspectParticipant={onInspectParticipant}
            onSelectActiveParticipant={handleSelectActiveParticipant}
            onToggleInitiative={handleToggleInitiative}
            participants={tracker.creatures}
            readOnly={readOnly}
            title="Encounter Creatures"
          />
        </div>
      )}
      {readOnly ? (
        <TrackerList
          activeParticipantId={tracker.activeParticipantId}
          icon={<Swords size={16} aria-hidden="true" />}
          listKey="initiativeOrder"
          onInspectParticipant={onInspectParticipant}
          onSelectActiveParticipant={handleSelectActiveParticipant}
          onToggleInitiative={handleToggleInitiative}
          participants={tracker.initiativeOrder}
          slotInfo={slotInfo}
          readOnly
          title="Initiative Order"
        />
      ) : (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
          <TrackerList
            activeParticipantId={tracker.activeParticipantId}
            groupMode={isGroupMode}
            groupToolbar={
              isGroupMode ? (
                <LiveEncounterGroupToolbar
                  groupableTypeCount={countGroupableTypes(tracker)}
                  selectedCount={selectedIds.length}
                  selectionHasPack={tracker.initiativeOrder.some(
                    (participant) =>
                      Boolean(participant.groupId) &&
                      selectedIds.includes(participant.participantId)
                  )}
                  onClear={() => setSelectedIds([])}
                  onGroup={handleGroupSelected}
                  onGroupSameType={handleGroupSameType}
                  onUngroup={handleUngroupSelected}
                />
              ) : null
            }
            headerAction={
              <div className={styles.liveTrackerListHeaderActions}>
                <ActionButton
                  role="switch"
                  aria-checked={isGroupMode}
                  variant={isGroupMode ? "FILL" : "OUTLINE"}
                  icon={<Link2 size={14} aria-hidden="true" />}
                  fullWidth={false}
                  size="xs"
                  title="Pick creatures to share one turn"
                  onClick={handleToggleGroupMode}
                >
                  {isGroupMode ? "Done grouping" : "Group"}
                </ActionButton>
                <ActionButton
                  icon={<Dices size={14} aria-hidden="true" />}
                  fullWidth={false}
                  size="xs"
                  disabled={!hasUnrolledCreatures}
                  title="Roll initiative for the creatures in the order that have no value yet"
                  onClick={handleRollCreatures}
                >
                  Roll creatures
                </ActionButton>
              </div>
            }
            icon={<Swords size={16} aria-hidden="true" />}
            listKey="initiativeOrder"
            onChangeInitiative={handleChangeInitiative}
            onDamageCreature={onDamageCreature}
            onResolveInitiativeRequest={handleResolveInitiativeRequest}
            onToggleGroup={handleLeavePack}
            onToggleSelect={handleToggleSelect}
            selectedIds={selectedIds}
            slotInfo={slotInfo}
            onInspectParticipant={onInspectParticipant}
            onSelectActiveParticipant={handleSelectActiveParticipant}
            onToggleInitiative={handleToggleInitiative}
            participants={tracker.initiativeOrder}
            title="Initiative Order"
          />
        </DndContext>
      )}
    </div>
  );
}

export default CampaignLiveEncounterTrackerBoard;
