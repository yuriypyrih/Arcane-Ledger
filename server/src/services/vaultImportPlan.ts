import type { ParsedImportFile } from "./vaultImportParse.js";
import { normalizeTitleKey } from "../utils/vaultMarkdown.js";

/** Decides, without writing, what an import does with each file. The existing-page lookup is injected. */

export const IMPORT_DUPLICATE_STRATEGIES = ["skip", "rename", "append"] as const;
export type ImportDuplicateStrategy = (typeof IMPORT_DUPLICATE_STRATEGIES)[number];

export type ImportAction = "create" | "skip" | "rename" | "append";

export type ExistingPageInfo = { id: string; title: string; content: string };

/** Finds live pages by title key; keys with no page are absent from the result. */
export type ExistingPageLoader = (titleKeys: string[]) => Promise<Map<string, ExistingPageInfo>>;

export type ImportPlanItem = {
  file: ParsedImportFile;
  action: ImportAction;
  /** Title the page ends up with (differs from the file's title when renamed). */
  finalTitle: string;
  finalTitleKey: string;
  /** Aliases that do not collide with any other page or title. */
  aliases: string[];
  reason: string;
  warnings: string[];
};

const RENAME_ATTEMPTS = 50;

export async function planImport(
  files: ParsedImportFile[],
  strategy: ImportDuplicateStrategy,
  loadExisting: ExistingPageLoader,
  claimedAliasKeys: ReadonlySet<string>
): Promise<ImportPlanItem[]> {
  const known = await loadExisting([...new Set(files.map((file) => file.titleKey))]);
  const checked = new Set(files.map((file) => file.titleKey));
  /** Pages the earlier files of this same payload will create, by title key. */
  const planned = new Map<string, ExistingPageInfo>();
  const claimed = new Set(claimedAliasKeys);
  const items: ImportPlanItem[] = [];

  const lookup = async (key: string) => {
    const earlier = planned.get(key);

    if (earlier) {
      return earlier;
    }

    if (!checked.has(key)) {
      checked.add(key);

      for (const [foundKey, page] of await loadExisting([key])) {
        known.set(foundKey, page);
      }
    }

    return known.get(key) ?? null;
  };

  for (const file of files) {
    let action: ImportAction = "create";
    let finalTitle = file.title;
    let reason = "";
    const existing = await lookup(file.titleKey);

    if (existing) {
      if (existing.content === file.body) {
        action = "skip";
        reason = "A page with this title and identical content already exists.";
      } else if (strategy === "skip") {
        action = "skip";
        reason = "A page with this title already exists.";
      } else if (strategy === "append") {
        action = file.body.trim().length === 0 || existing.content.includes(file.body.trim()) ? "skip" : "append";
        reason =
          action === "skip"
            ? "The existing page already contains this text."
            : "The text is added to the end of the existing page.";
      } else {
        action = "rename";

        for (let attempt = 2; attempt < RENAME_ATTEMPTS + 2; attempt += 1) {
          finalTitle = `${file.title} (${attempt})`;
          const taken = await lookup(normalizeTitleKey(finalTitle));

          if (!taken) {
            reason = `A page with this title exists; imported as "${finalTitle}".`;
            break;
          }

          if (taken.content === file.body) {
            action = "skip";
            reason = "An earlier import of this file already exists.";
            break;
          }

          if (attempt === RENAME_ATTEMPTS + 1) {
            action = "skip";
            reason = "No free title was found for the renamed page.";
          }
        }
      }
    }

    const finalTitleKey = normalizeTitleKey(finalTitle);
    const warnings = [...file.warnings];
    const aliases: string[] = [];

    if (action === "create" || action === "rename") {
      claimed.add(finalTitleKey);

      for (const alias of file.aliases) {
        const aliasKey = normalizeTitleKey(alias);

        if (aliasKey === finalTitleKey) {
          continue;
        }

        if (claimed.has(aliasKey) || known.has(aliasKey) || planned.has(aliasKey)) {
          warnings.push(`Alias "${alias.slice(0, 60)}" is already used by another page and was skipped.`);
        } else {
          claimed.add(aliasKey);
          aliases.push(alias);
        }
      }

      planned.set(finalTitleKey, { id: "", title: finalTitle, content: file.body });
    } else if (action === "append") {
      planned.set(finalTitleKey, { id: existing?.id ?? "", title: finalTitle, content: `${existing?.content ?? ""}\n\n${file.body}` });
    }

    items.push({ file, action, finalTitle, finalTitleKey, aliases, reason, warnings });
  }

  return items;
}
