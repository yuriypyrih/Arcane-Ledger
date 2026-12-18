import type { VaultCanonStatus, VaultEntityType } from "../models/VaultPage.js";
import { extractWikiLinks, normalizeTitleKey } from "../utils/vaultMarkdown.js";

/** Pure helpers that choose and format the vault excerpt sent to the model. No database access. */

const PHRASE_WORDS_MAX = 4;
const PHRASE_KEYS_MAX = 1500;
const SEARCH_TOKENS_MAX = 30;
const HASHTAGS_MAX = 10;
const PAGE_EXCERPT_CHARS = 700;
const CONTEXT_CHARS_MAX = 24_000;

export type ContextReason = "title" | "text" | "tag" | "neighbour";

/** Higher wins when the same page is found several ways. */
const REASON_WEIGHT: Record<ContextReason, number> = { title: 4, text: 3, tag: 2, neighbour: 1 };

export type ContextPage = {
  id: string;
  title: string;
  aliases: string[];
  tags: string[];
  entityType: VaultEntityType;
  canonStatus: VaultCanonStatus;
  content: string;
  reason: ContextReason;
  /** Text-index relevance, used to order pages found by the same reason. */
  score: number;
};

export type CandidateTerms = {
  /** Normalized 1-4 word phrases of the text, for exact title and alias matches. */
  phraseKeys: string[];
  /** Distinct lowercase words for the text index. */
  tokens: string[];
  hashtags: string[];
};

export function extractCandidateTerms(text: string): CandidateTerms {
  const linkKeys = extractWikiLinks(text, 50).map((link) => link.targetKey);
  const words = (text.normalize("NFKC").match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? []).map((word) =>
    word.toLowerCase()
  );
  const phrases = new Set<string>(linkKeys);

  for (let start = 0; start < words.length && phrases.size < PHRASE_KEYS_MAX; start += 1) {
    for (let length = 1; length <= PHRASE_WORDS_MAX && start + length <= words.length; length += 1) {
      phrases.add(normalizeTitleKey(words.slice(start, start + length).join(" ")));
    }
  }

  const tokens = [...new Set(words.filter((word) => word.length >= 3))].slice(0, SEARCH_TOKENS_MAX);
  const hashtags = [
    ...new Set(
      [...text.matchAll(/(?:^|\s)#([\p{L}\p{N}_/-]{2,40})/gu)].map((match) => (match[1] ?? "").toLowerCase())
    )
  ].slice(0, HASHTAGS_MAX);

  return { phraseKeys: [...phrases].slice(0, PHRASE_KEYS_MAX), tokens, hashtags };
}

/** One entry per page (its strongest reason), best first, cut to `max`. */
export function rankContextPages(candidates: ContextPage[], max: number): ContextPage[] {
  const best = new Map<string, ContextPage>();

  for (const candidate of candidates) {
    const current = best.get(candidate.id);

    if (
      !current ||
      REASON_WEIGHT[candidate.reason] > REASON_WEIGHT[current.reason] ||
      (candidate.reason === current.reason && candidate.score > current.score)
    ) {
      best.set(candidate.id, candidate);
    }
  }

  return [...best.values()]
    .sort(
      (a, b) =>
        REASON_WEIGHT[b.reason] - REASON_WEIGHT[a.reason] || b.score - a.score || a.title.localeCompare(b.title)
    )
    .slice(0, max);
}

/** Makes sure untrusted text cannot contain the data delimiter or fake instructions framing. */
function neutralize(text: string) {
  return text.replace(/<<<|>>>/g, "<·<").replaceAll("\u0000", "");
}

/**
 * Formats pages as delimited data blocks within a character budget. `nonce` is random per request
 * so page text cannot reproduce the closing delimiter.
 */
export function buildContextBlock(
  pages: ContextPage[],
  nonce: string,
  options: { maxChars?: number; excerptChars?: number } = {}
) {
  const maxChars = options.maxChars ?? CONTEXT_CHARS_MAX;
  const excerptChars = options.excerptChars ?? PAGE_EXCERPT_CHARS;
  const included: ContextPage[] = [];
  const blocks: string[] = [];
  let used = 0;

  for (const page of pages) {
    const excerpt = neutralize(page.content.slice(0, excerptChars)).trim();
    const header = neutralize(
      `title: ${page.title} | type: ${page.entityType} | canon: ${page.canonStatus}` +
        (page.aliases.length > 0 ? ` | aliases: ${page.aliases.join("; ")}` : "") +
        (page.tags.length > 0 ? ` | tags: ${page.tags.join(", ")}` : "")
    );
    const block = `<<<PAGE ${nonce}>>>\n${header}\n${excerpt}\n<<<END_PAGE ${nonce}>>>`;

    if (used + block.length > maxChars) {
      break;
    }

    used += block.length;
    blocks.push(block);
    included.push(page);
  }

  return { text: blocks.join("\n"), included };
}

export function wrapGmNote(text: string, nonce: string) {
  return `<<<GM_NOTE ${nonce}>>>\n${neutralize(text)}\n<<<END_GM_NOTE ${nonce}>>>`;
}
