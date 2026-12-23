import type { DiceRollerRequest } from "../components/DicePage/DiceRollerPopup";
import { submitInitiative } from "../api";
import { getPendingInitiative, refreshMyCombat } from "./combatStore";

/**
 * If the GM asked this character for initiative, sends the rolled total to the GM when the
 * sheet's own initiative roll finishes. The roll itself still goes through the sheet, so
 * class features, advantage and spent resources match the sheet exactly.
 */
export function withInitiativeSubmission(
  request: DiceRollerRequest,
  remoteCharacterId: string | undefined
): DiceRollerRequest {
  const pending = getPendingInitiative(remoteCharacterId);

  if (!pending) {
    return request;
  }

  return {
    ...request,
    onResolvedResult: (resolved) => {
      request.onResolvedResult?.(resolved);

      // The first entry is the Initiative roll itself. Extra entries are other effects.
      const total = resolved.results[0]?.result.total ?? resolved.result.total;

      if (Number.isInteger(total)) {
        void submitInitiative(pending.campaignId, pending.characterId, total, {
          suppressFailureToast: true
        })
          .catch(() => undefined)
          .finally(() => void refreshMyCombat());
      }
    }
  };
}
