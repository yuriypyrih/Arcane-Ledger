import type { VaultPageSummary } from "../../../api/vault";

/** Mirrors the server's title key: NFKC, trimmed, whitespace collapsed, lowercase. */
export function normalizeVaultKey(value: string): string {
  return value.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
}

export type WikiTarget = {
  target: string;
  heading: string | null;
  display: string | null;
};

/** Splits the inside of `[[...]]`: `Name`, `Name#Heading`, `Name|shown`, or both. */
export function parseWikiTarget(inner: string): WikiTarget {
  const pipe = inner.indexOf("|");
  const left = pipe === -1 ? inner : inner.slice(0, pipe);
  const display = pipe === -1 ? null : inner.slice(pipe + 1).trim() || null;
  const hash = left.indexOf("#");
  const target = (hash === -1 ? left : left.slice(0, hash)).trim();
  const heading = hash === -1 ? null : left.slice(hash + 1).trim() || null;

  return { target, heading, display };
}

export type TitleIndex = Map<string, VaultPageSummary>;

/** Resolves links like the server: title first, then alias, the oldest page winning a tie. */
export function buildTitleIndex(pages: readonly VaultPageSummary[]): TitleIndex {
  const byTitle: TitleIndex = new Map();
  const byAlias: TitleIndex = new Map();
  const sorted = [...pages].sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  for (const page of sorted) {
    if (page.archivedAt) continue;
    const titleKey = normalizeVaultKey(page.title);
    if (!byTitle.has(titleKey)) byTitle.set(titleKey, page);
    for (const alias of page.aliases) {
      const aliasKey = normalizeVaultKey(alias);
      if (!byAlias.has(aliasKey)) byAlias.set(aliasKey, page);
    }
  }

  const index: TitleIndex = new Map(byAlias);
  for (const [key, page] of byTitle) index.set(key, page);

  return index;
}

export function resolveWikiTarget(index: TitleIndex, target: string): VaultPageSummary | null {
  return index.get(normalizeVaultKey(target)) ?? null;
}
