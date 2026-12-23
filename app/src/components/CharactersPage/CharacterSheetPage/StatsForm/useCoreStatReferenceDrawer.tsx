import { getPartyGroupLiveEncounter } from "../../../../api/partyGroups";
import { useAppSelector } from "../../../../store";
import {
  getClassLevel,
  getClassSubclassId
} from "../../../../pages/CharactersPage/multiclassState";
import { useState } from "react";
import { Pencil } from "lucide-react";
import {
  getStatOverrideMaximum,
  movementOverrideKeys,
  movementOverrideLabels,
  setStatOverride,
  statOverrideKeys,
  statOverrideLabels,
  type StatOverrideKey
} from "../../../../pages/CharactersPage/statOverrides";
import SheetActionButton from "../SheetActionButton";
import StatOverrideModal, { type StatOverrideField } from "./StatOverrideModal";
import { useReadOnlySheet } from "../readOnlySheetContext";
import { getClassHitDicePools } from "../../../../pages/CharactersPage/hitDice";
import { useDiceRollerPopup } from "../../../DicePage/DiceRollerPopup";
import type { Character } from "../../../../types";
import {
  getBarbarianPersistentRageUsesRemainingForCharacter,
  getBarbarianPersistentRageUsesTotalForCharacter,
  getBardicInspirationDieForCharacter,
  getBardicInspirationUsesRemainingForCharacter,
  getMonkMartialArtsDieForCharacter,
  getMonkUncannyMetabolismUsesRemainingForCharacter,
  getMonkUncannyMetabolismUsesTotalForCharacter,
  hasRogueThiefThiefsReflexesForCharacter
} from "../../../../pages/CharactersPage/classFeatures";
import { setArmorClassFormulaSelectionForCharacter } from "../../../../pages/CharactersPage/armor";
import { getCharacterRuntime } from "../../../../pages/CharactersPage/characterRuntime/characterRuntime";
import type { PersistCharacterUpdater } from "../../../../pages/CharactersPage/CharacterSheetPage/types";
import { getRollModeFromIndicators } from "../../../RollStatePill/rollState";
import {
  getPurpleDragonRookRallyingCryStateForCharacter,
  hasZhentarimRuffianForCharacter
} from "../../../../pages/CharactersPage/feats/runtime";
import HitDiceManagementModal from "./HitDiceManagementModal";
import ArmorClassFormulaFooter from "./ArmorClassFormulaFooter";
import InitiativeReferenceFooter from "./InitiativeReferenceFooter";
import StatReferenceDrawer, { type SelectedStatReference } from "./StatReferenceDrawer";
import { withInitiativeSubmission } from "../../../../liveCombat/initiativeSubmission";
import { applyInitiativeRollCharacterEffects, createInitiativeRollRequest } from "./initiativeRoll";
import InitiativeRerollModal from "./InitiativeRerollModal";
import type { CoreStatCard } from "./coreStatModel";

type CoreStatReferenceDrawerResult = {
  coreStatReferenceDrawer: JSX.Element | null;
  openCoreStatReference: (card: CoreStatCard) => void;
};

export function useCoreStatReferenceDrawer(
  character: Character,
  onPersistCharacter: PersistCharacterUpdater
): CoreStatReferenceDrawerResult {
  const readOnly = useReadOnlySheet();
  const [selectedStatReference, setSelectedStatReference] = useState<SelectedStatReference | null>(
    null
  );
  const [isHitDiceManagementOpen, setIsHitDiceManagementOpen] = useState(false);
  const membership = useAppSelector((state) => {
    const remoteId = character.storageMetadata?.sync?.remoteId;

    return remoteId ? state.dmTools.membershipsByCharacterId[remoteId] : undefined;
  });
  const [rerollPrompt, setRerollPrompt] = useState<{
    current: number;
    pending: number | null;
  } | null>(null);
  const [selectedCoreStatKey, setSelectedCoreStatKey] = useState<string | null>(null);
  const [editingOverride, setEditingOverride] = useState<StatOverrideKey | null>(null);
  const [useUncannyMetabolismOnInitiative, setUseUncannyMetabolismOnInitiative] = useState(false);
  const [usePersistentRageOnInitiative, setUsePersistentRageOnInitiative] = useState(false);
  const [
    usePurpleDragonRookRallyingCryOnInitiative,
    setUsePurpleDragonRookRallyingCryOnInitiative
  ] = useState(false);
  const [
    useZhentarimRuffianFamilyFirstOnInitiative,
    setUseZhentarimRuffianFamilyFirstOnInitiative
  ] = useState(false);
  const [useTandemFootworkOnInitiative, setUseTandemFootworkOnInitiative] = useState(false);
  const [isDiceRollerSettingsOpen, setIsDiceRollerSettingsOpen] = useState(false);
  const { openDiceRoller, diceRollerPopup } = useDiceRollerPopup();

  const combatSummary = getCharacterRuntime(character).combatSummary;
  const { coreStats } = combatSummary;
  const armorClassResolution = coreStats.armorClassResolution;
  const persistentRageUsesTotal = getBarbarianPersistentRageUsesTotalForCharacter(character);
  const persistentRageUsesRemaining =
    getBarbarianPersistentRageUsesRemainingForCharacter(character);
  const hasPersistentRage = persistentRageUsesTotal > 0;
  const uncannyMetabolismUsesTotal = getMonkUncannyMetabolismUsesTotalForCharacter(character);
  const uncannyMetabolismUsesRemaining =
    getMonkUncannyMetabolismUsesRemainingForCharacter(character);
  const hasUncannyMetabolism = uncannyMetabolismUsesTotal > 0;
  const purpleDragonRookRallyingCryState =
    getPurpleDragonRookRallyingCryStateForCharacter(character);
  const hasPurpleDragonRookRallyingCry = purpleDragonRookRallyingCryState !== null;
  const hasZhentarimRuffianFamilyFirst = hasZhentarimRuffianForCharacter(character);
  const zhentarimRuffianFamilyFirstAvailable =
    hasZhentarimRuffianFamilyFirst && character.heroicInspiration;
  const hasTandemFootwork =
    getClassSubclassId(character, "Bard") === "bard-college-of-dance" &&
    getClassLevel(character, "Bard") >= 6;
  const bardicInspirationDie = getBardicInspirationDieForCharacter(character);
  const bardicInspirationUsesRemaining = getBardicInspirationUsesRemainingForCharacter(character);
  const tandemFootworkAvailable =
    hasTandemFootwork && bardicInspirationDie !== null && bardicInspirationUsesRemaining > 0;
  const initiativeBreakdown = coreStats.initiativeBreakdown;
  const monkMartialArtsDie = getMonkMartialArtsDieForCharacter(character);
  const hasThiefsReflexes = hasRogueThiefThiefsReflexesForCharacter(character);
  const selectedCard = coreStats.cards.find((card) => card.key === selectedCoreStatKey);
  const currentReference = selectedCard
    ? coreStats.getReferenceForCard(selectedCard)
    : selectedStatReference;
  const resolvedSelectedStatReference =
    currentReference?.keyword === "Armor Class"
      ? { ...currentReference, warning: armorClassResolution.warning }
      : currentReference;
  const selectedOverrideKey = statOverrideKeys.find((key) => key === selectedCoreStatKey);
  const overrideFields: StatOverrideField[] =
    editingOverride === "speed"
      ? movementOverrideKeys.map((key) => ({
          key,
          label: `${movementOverrideLabels[key]} speed (ft)`,
          value: Math.max(
            0,
            Math.min(
              300,
              Math.floor(
                character.statOverrides?.speed?.values[key] ??
                  coreStats.movementSpeedBreakdowns[key].total ??
                  0
              )
            )
          ),
          maximum: 300
        }))
      : editingOverride
        ? [
            {
              key: editingOverride,
              label: statOverrideLabels[editingOverride],
              value: Math.max(
                0,
                Math.min(
                  getStatOverrideMaximum(editingOverride),
                  Math.floor(
                    character.statOverrides?.[editingOverride]?.value ??
                      (editingOverride === "armorClass"
                        ? armorClassResolution.activeFormula.breakdown.total
                        : editingOverride === "initiative"
                          ? initiativeBreakdown.total
                          : coreStats[editingOverride])
                  )
                )
              ),
              maximum: getStatOverrideMaximum(editingOverride)
            }
          ]
        : [];

  function closeCoreStatReference() {
    setEditingOverride(null);
    setSelectedCoreStatKey(null);
    setIsDiceRollerSettingsOpen(false);
    setUsePersistentRageOnInitiative(false);
    setUsePurpleDragonRookRallyingCryOnInitiative(false);
    setUseZhentarimRuffianFamilyFirstOnInitiative(false);
    setUseTandemFootworkOnInitiative(false);
    setUseUncannyMetabolismOnInitiative(false);
    setSelectedStatReference(null);
  }

  function openCoreStatReference(card: CoreStatCard) {
    setSelectedCoreStatKey(card.key);
    if (card.key === "hitDice") {
      closeCoreStatReference();
      if (readOnly) {
        setSelectedStatReference({
          ...coreStats.getReferenceForCard(card),
          detailCards: getClassHitDicePools(character).map((pool) => ({
            label: `${pool.className} ${pool.die.toUpperCase()}`,
            value: `${pool.remaining}/${pool.total} remaining`
          }))
        });
      } else {
        setIsHitDiceManagementOpen(true);
      }
      return;
    }

    if (card.label === "Initiative" && hasPersistentRage) {
      setUsePersistentRageOnInitiative(false);
    }

    if (card.label === "Initiative" && hasPurpleDragonRookRallyingCry) {
      setUsePurpleDragonRookRallyingCryOnInitiative(false);
    }

    if (card.label === "Initiative" && hasZhentarimRuffianFamilyFirst) {
      setUseZhentarimRuffianFamilyFirstOnInitiative(false);
    }

    if (card.label === "Initiative" && hasUncannyMetabolism) {
      setUseUncannyMetabolismOnInitiative(false);
    }

    if (card.label === "Initiative" && hasTandemFootwork) {
      setUseTandemFootworkOnInitiative(false);
    }

    setIsDiceRollerSettingsOpen(false);
    setSelectedStatReference(coreStats.getReferenceForCard(card));
  }

  function selectArmorClassFormula(formulaKey: string) {
    if (readOnly) return;
    onPersistCharacter((currentCharacter) =>
      setArmorClassFormulaSelectionForCharacter(currentCharacter, formulaKey)
    );
  }

  /** Rolling again while combat already has this character's initiative asks the GM first. */
  async function requestInitiativeRoll() {
    if (readOnly) return;

    if (membership) {
      try {
        const { liveEncounterTracker } = await getPartyGroupLiveEncounter(membership.partyGroupId, {
          suppressFailureToast: true
        });
        const mine =
          liveEncounterTracker?.status.state === "valid"
            ? [...liveEncounterTracker.partyMembers, ...liveEncounterTracker.initiativeOrder].find(
                (participant) =>
                  participant.kind === "party-member" &&
                  participant.characterId === membership.characterId
              )
            : undefined;

        if (mine && mine.initiative !== null && mine.initiative !== undefined) {
          setRerollPrompt({ current: mine.initiative, pending: mine.pendingInitiative ?? null });
          return;
        }
      } catch {
        // Offline or the tracker is unreachable: roll as usual.
      }
    }

    rollInitiative();
  }

  function rollInitiative() {
    if (readOnly) return;
    onPersistCharacter((currentCharacter) => {
      return applyInitiativeRollCharacterEffects(currentCharacter, {
        usePersistentRageOnInitiative,
        usePurpleDragonRookRallyingCryOnInitiative,
        useZhentarimRuffianFamilyFirstOnInitiative,
        useTandemFootworkOnInitiative,
        useUncannyMetabolismOnInitiative,
        zhentarimRuffianFamilyFirstAvailable,
        tandemFootworkAvailable
      });
    });

    const initiativeRequest = createInitiativeRollRequest({
      initiativeBreakdown,
      bardicInspirationDie,
      monkMartialArtsDie,
      hasThiefsReflexes,
      usePersistentRageOnInitiative,
      usePurpleDragonRookRallyingCryOnInitiative,
      useZhentarimRuffianFamilyFirstOnInitiative,
      useTandemFootworkOnInitiative,
      useUncannyMetabolismOnInitiative,
      zhentarimRuffianFamilyFirstAvailable,
      tandemFootworkAvailable,
      characterLevel: character.level,
      onPersistCharacter,
      rollMode: getRollModeFromIndicators(selectedStatReference?.rollIndicators)
    });

    openDiceRoller(
      withInitiativeSubmission(initiativeRequest, character.storageMetadata?.sync?.remoteId)
    );

    if (useUncannyMetabolismOnInitiative) {
      setUseUncannyMetabolismOnInitiative(false);
    }

    if (usePurpleDragonRookRallyingCryOnInitiative) {
      setUsePurpleDragonRookRallyingCryOnInitiative(false);
    }

    if (useZhentarimRuffianFamilyFirstOnInitiative) {
      setUseZhentarimRuffianFamilyFirstOnInitiative(false);
    }
  }

  const coreStatReferenceDrawer = (
    <>
      {rerollPrompt && membership ? (
        <InitiativeRerollModal
          character={character}
          currentInitiative={rerollPrompt.current}
          membership={membership}
          pendingInitiative={rerollPrompt.pending}
          onClose={() => setRerollPrompt(null)}
        />
      ) : null}
      {!readOnly && isHitDiceManagementOpen ? (
        <HitDiceManagementModal
          character={character}
          onPersistCharacter={onPersistCharacter}
          onClose={() => setIsHitDiceManagementOpen(false)}
        />
      ) : null}
      {resolvedSelectedStatReference ? (
        <StatReferenceDrawer
          reference={resolvedSelectedStatReference}
          headerAction={
            !readOnly && selectedOverrideKey ? (
              <SheetActionButton onClick={() => setEditingOverride(selectedOverrideKey)}>
                <Pencil size={16} aria-hidden="true" />
              </SheetActionButton>
            ) : null
          }
          footer={
            resolvedSelectedStatReference.keyword === "Armor Class" &&
            armorClassResolution.formulas.length >= 2 ? (
              <ArmorClassFormulaFooter
                formulas={armorClassResolution.formulas}
                selectedFormulaKey={armorClassResolution.selectedFormula.key}
                onFormulaChange={selectArmorClassFormula}
              />
            ) : resolvedSelectedStatReference.keyword === "Initiative" ? (
              <InitiativeReferenceFooter
                hasUncannyMetabolism={hasUncannyMetabolism}
                uncannyMetabolismUsesRemaining={uncannyMetabolismUsesRemaining}
                uncannyMetabolismUsesTotal={uncannyMetabolismUsesTotal}
                useUncannyMetabolismOnInitiative={useUncannyMetabolismOnInitiative}
                onUseUncannyMetabolismChange={setUseUncannyMetabolismOnInitiative}
                hasPersistentRage={hasPersistentRage}
                persistentRageUsesRemaining={persistentRageUsesRemaining}
                persistentRageUsesTotal={persistentRageUsesTotal}
                usePersistentRageOnInitiative={usePersistentRageOnInitiative}
                onUsePersistentRageChange={setUsePersistentRageOnInitiative}
                hasPurpleDragonRookRallyingCry={hasPurpleDragonRookRallyingCry}
                purpleDragonRookRallyingCryUsesRemaining={
                  purpleDragonRookRallyingCryState?.usesRemaining ?? 0
                }
                purpleDragonRookRallyingCryUsesTotal={
                  purpleDragonRookRallyingCryState?.usesTotal ?? 0
                }
                usePurpleDragonRookRallyingCryOnInitiative={
                  usePurpleDragonRookRallyingCryOnInitiative
                }
                onUsePurpleDragonRookRallyingCryChange={
                  setUsePurpleDragonRookRallyingCryOnInitiative
                }
                hasZhentarimRuffianFamilyFirst={hasZhentarimRuffianFamilyFirst}
                zhentarimRuffianFamilyFirstAvailable={zhentarimRuffianFamilyFirstAvailable}
                useZhentarimRuffianFamilyFirstOnInitiative={
                  useZhentarimRuffianFamilyFirstOnInitiative
                }
                onUseZhentarimRuffianFamilyFirstChange={
                  setUseZhentarimRuffianFamilyFirstOnInitiative
                }
                hasTandemFootwork={hasTandemFootwork}
                tandemFootworkAvailable={tandemFootworkAvailable}
                useTandemFootworkOnInitiative={useTandemFootworkOnInitiative}
                onUseTandemFootworkChange={setUseTandemFootworkOnInitiative}
                isDiceRollerSettingsOpen={isDiceRollerSettingsOpen}
                onDiceRollerSettingsOpenChange={setIsDiceRollerSettingsOpen}
                onRollInitiative={() => void requestInitiativeRoll()}
              />
            ) : null
          }
          onClose={closeCoreStatReference}
        />
      ) : null}
      {!readOnly && editingOverride ? (
        <StatOverrideModal
          key={editingOverride}
          label={statOverrideLabels[editingOverride]}
          enabled={character.statOverrides?.[editingOverride]?.enabled ?? false}
          fields={overrideFields}
          onClose={() => setEditingOverride(null)}
          onSave={(enabled, values) => {
            onPersistCharacter((current) =>
              setStatOverride(
                current,
                editingOverride,
                editingOverride === "speed"
                  ? { enabled, values }
                  : { enabled, value: values[editingOverride] }
              )
            );
            setEditingOverride(null);
          }}
        />
      ) : null}
      {!readOnly && diceRollerPopup}
    </>
  );

  return {
    coreStatReferenceDrawer,
    openCoreStatReference
  };
}
