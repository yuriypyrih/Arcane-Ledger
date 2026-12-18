/** Pure helpers for GM Vault markdown: wiki links, title keys, snippets, and frontmatter. */

export const WIKI_LINK_TARGET_MAX_LENGTH = 200;
export const WIKI_LINKS_PER_PAGE_MAX = 500;

export type WikiLink = {
  /** Index of the opening `[[` in the original content. */
  start: number;
  /** Index just after the closing `]]`. */
  end: number;
  /** The whole `[[...]]` as written. */
  rawText: string;
  /** Target text as written (no heading or alias), trimmed. */
  targetText: string;
  targetKey: string;
  heading: string | null;
  alias: string | null;
};

/** Case-, width- and whitespace-insensitive key used to match titles, aliases and link targets. */
export function normalizeTitleKey(value: string) {
  return value.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
}

/** Blanks out fenced and inline code with spaces so offsets in the original text stay valid. */
export function maskCode(content: string) {
  let inFence: string | null = null;
  const lines = content.split("\n").map((line) => {
    const fence = /^\s{0,3}(`{3,}|~{3,})/.exec(line);

    if (inFence) {
      if (fence && fence[1]?.startsWith(inFence[0] ?? "") && fence[1].length >= inFence.length) {
        inFence = null;
      }

      return " ".repeat(line.length);
    }

    if (fence) {
      inFence = fence[1] ?? null;
      return " ".repeat(line.length);
    }

    return line.replace(/(`+)(?!`)[^\n]*?[^`\n]\1(?!`)/g, (match) => " ".repeat(match.length));
  });

  return lines.join("\n");
}

/** Embeds of images, audio, video and PDFs are attachments, not links to pages. */
const ATTACHMENT_TARGET_PATTERN = /\.(png|jpe?g|gif|webp|svg|bmp|avif|pdf|mp3|wav|ogg|m4a|mp4|webm|mov)$/i;

const WIKI_LINK_PATTERN = /\[\[([^[\]\n|#]+?)(?:#([^[\]\n|]*))?(?:\|([^[\]\n]*))?\]\]/g;

/** Finds [[Page]], [[Page|alias]] and [[Page#heading]] links, ignoring code. */
export function extractWikiLinks(content: string, max = WIKI_LINKS_PER_PAGE_MAX): WikiLink[] {
  const masked = maskCode(content);
  const links: WikiLink[] = [];

  for (const match of masked.matchAll(WIKI_LINK_PATTERN)) {
    const start = match.index ?? 0;
    const targetText = (match[1] ?? "").trim();

    if (
      targetText.length === 0 ||
      targetText.length > WIKI_LINK_TARGET_MAX_LENGTH ||
      ATTACHMENT_TARGET_PATTERN.test(targetText) ||
      masked[start - 1] === "\\"
    ) {
      continue;
    }

    const end = start + match[0].length;

    links.push({
      start,
      end,
      rawText: content.slice(start, end),
      targetText,
      targetKey: normalizeTitleKey(targetText),
      heading: match[2] === undefined ? null : match[2].trim(),
      alias: match[3] === undefined ? null : match[3].trim()
    });

    if (links.length >= max) {
      break;
    }
  }

  return links;
}

/** Rewrites link targets in place; `mapTarget` returns the new target text or null to keep a link. */
export function replaceWikiLinkTargets(
  content: string,
  mapTarget: (link: WikiLink) => string | null
) {
  let result = content;

  for (const link of extractWikiLinks(content).reverse()) {
    const target = mapTarget(link);

    if (target === null) {
      continue;
    }

    const heading = link.heading === null ? "" : `#${link.heading}`;
    const alias = link.alias === null ? "" : `|${link.alias}`;

    result = `${result.slice(0, link.start)}[[${target}${heading}${alias}]]${result.slice(link.end)}`;
  }

  return result;
}

/** One-line excerpt of `content` around `index`, with whitespace collapsed. */
export function snippetAround(content: string, index: number, radius = 80) {
  const from = Math.max(0, index - radius);
  const to = Math.min(content.length, index + radius);
  const text = content.slice(from, to).replace(/\s+/g, " ").trim();

  return `${from > 0 ? "…" : ""}${text}${to < content.length ? "…" : ""}`;
}

export type FrontmatterValue = string | number | boolean | string[];

/** Keys that would change an object's prototype instead of storing a value. */
const UNSAFE_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function parseScalar(raw: string): string | number | boolean {
  let value = raw.trim();

  if (value.startsWith('"') && value.endsWith('"') && value.length >= 2) {
    try {
      return JSON.parse(value) as string;
    } catch {
      return value.slice(1, -1);
    }
  }

  if (value.startsWith("'") && value.endsWith("'") && value.length >= 2) {
    return value.slice(1, -1).replace(/''/g, "'");
  }

  // An unquoted value ends at a trailing " #comment", as in YAML.
  value = value.replace(/\s+#.*$/, "");

  if (value === "true" || value === "false") {
    return value === "true";
  }

  return /^-?\d+(\.\d+)?$/.test(value) ? Number(value) : value;
}

/** Splits `[a, "b, c", 'd']` into items; commas inside quotes do not split. */
function parseInlineList(raw: string) {
  const inner = raw.trim().slice(1, -1);
  const items: string[] = [];
  let current = "";
  let quote: string | null = null;

  for (let index = 0; index < inner.length; index += 1) {
    const char = inner[index] ?? "";

    if (quote) {
      current += char;

      if (char === "\\" && quote === '"') {
        current += inner[index + 1] ?? "";
        index += 1;
      } else if (char === quote) {
        quote = null;
      }
    } else if (char === '"' || char === "'") {
      quote = char;
      current += char;
    } else if (char === ",") {
      items.push(current);
      current = "";
    } else {
      current += char;
    }
  }

  items.push(current);

  // `[]` has no items, but a quoted empty string is a real (empty) item.
  return items.filter((item) => item.trim().length > 0).map((item) => String(parseScalar(item)));
}

/** Reads a leading `---` YAML-style block of flat key/value pairs; the rest is the body. */
export function parseFrontmatter(markdown: string): {
  data: Record<string, FrontmatterValue>;
  body: string;
} {
  const text = markdown.startsWith("\uFEFF") ? markdown.slice(1) : markdown;
  const match = /^---[ \t]*\r?\n(?:([\s\S]*?)\r?\n)?---[ \t]*(?:\r?\n|$)/.exec(text);

  if (!match) {
    return { data: {}, body: text };
  }

  const data: Record<string, FrontmatterValue> = {};
  let listKey: string | null = null;

  for (const line of (match[1] ?? "").split(/\r?\n/)) {
    const item = /^\s*-\s+(.*)$/.exec(line);

    if (item && listKey) {
      const list = data[listKey];
      if (Array.isArray(list)) {
        list.push(String(parseScalar(item[1] ?? "")));
      }
      continue;
    }

    const pair = /^([A-Za-z0-9_][A-Za-z0-9_ -]*):(?:\s+(.*))?$/.exec(line);

    if (!pair) {
      continue;
    }

    const key = (pair[1] ?? "").trim();
    const raw = pair[2] ?? "";

    if (UNSAFE_KEYS.has(key)) {
      listKey = null;
    } else if (raw.trim() === "") {
      data[key] = [];
      listKey = key;
    } else if (raw.trim().startsWith("[") && raw.trim().endsWith("]")) {
      data[key] = parseInlineList(raw);
      listKey = null;
    } else {
      data[key] = parseScalar(raw);
      listKey = null;
    }
  }

  return { data, body: text.slice(match[0].length) };
}

function serializeScalar(value: string | number | boolean) {
  if (typeof value !== "string") {
    return String(value);
  }

  const needsQuotes =
    value === "" ||
    /^[\s'"[\]{}>|*&!%@`#-]|[:#]\s|\s$|\s#|[\r\n]/.test(value) ||
    /^(true|false|-?\d+(\.\d+)?)$/.test(value);

  return needsQuotes ? JSON.stringify(value) : value;
}

export function serializeFrontmatter(data: Record<string, FrontmatterValue>, body: string) {
  const entries = Object.entries(data);

  if (entries.length === 0) {
    return body;
  }

  const lines = entries.map(([key, value]) =>
    Array.isArray(value)
      ? `${key}: [${value.map((item) => JSON.stringify(item)).join(", ")}]`
      : `${key}: ${serializeScalar(value)}`
  );

  return `---\n${lines.join("\n")}\n---\n${body}`;
}
