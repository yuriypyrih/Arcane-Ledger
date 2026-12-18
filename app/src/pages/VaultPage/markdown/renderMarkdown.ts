import DOMPurify from "dompurify";
import { Marked, type Tokens } from "marked";
import { parseWikiTarget, resolveWikiTarget, type TitleIndex } from "./wikiLinks";

/**
 * Markdown to sanitized HTML for the vault preview. The source is GM-authored but can contain
 * pasted text, so the output is always sanitized: no scripts, handlers, or javascript: URLs, and
 * images only from https or this app.
 */

const CALLOUT_TYPES = ["note", "info", "tip", "warning", "danger", "quote", "secret", "example"];

let activeIndex: TitleIndex = new Map();

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const marked = new Marked({
  gfm: true,
  breaks: false,
  extensions: [
    {
      name: "wikilink",
      level: "inline",
      start(src: string) {
        const index = src.indexOf("[[");
        return index === -1 ? undefined : index;
      },
      tokenizer(src: string) {
        const match = /^\[\[([^\]\n]+?)\]\]/.exec(src);
        if (!match) return undefined;
        return { type: "wikilink", raw: match[0], inner: match[1]! };
      },
      renderer(token) {
        const parsed = parseWikiTarget((token as unknown as { inner: string }).inner);
        const label = parsed.display ?? (parsed.heading ? `${parsed.target} > ${parsed.heading}` : parsed.target);
        if (!parsed.target) return escapeHtml(token.raw);
        const page = resolveWikiTarget(activeIndex, parsed.target);

        if (page) {
          return `<a href="#" class="wikilink" data-wikilink="${escapeHtml(page.id)}">${escapeHtml(label)}</a>`;
        }

        return `<a href="#" class="wikilink wikilink-broken" data-wikilink-broken="${escapeHtml(parsed.target)}" title="Page not found. Click to create it.">${escapeHtml(label)}</a>`;
      }
    },
    {
      name: "hashtag",
      level: "inline",
      start(src: string) {
        const match = /(^|\s)#(?=[\p{L}\p{N}_/-]*\p{L})/u.exec(src);
        return match ? match.index + match[1]!.length : undefined;
      },
      tokenizer(src: string) {
        const match = /^#([\p{L}\p{N}_/-]*\p{L}[\p{L}\p{N}_/-]*)/u.exec(src);
        if (!match) return undefined;
        return { type: "hashtag", raw: match[0], tag: match[1]!.toLowerCase() };
      },
      renderer(token) {
        const tag = (token as unknown as { tag: string }).tag;
        return `<a href="#" class="hashtag" data-tag="${escapeHtml(tag)}">#${escapeHtml(tag)}</a>`;
      }
    }
  ],
  renderer: {
    blockquote(this: { parser: { parse: (tokens: Tokens.Generic[]) => string } }, token: Tokens.Blockquote) {
      const body = this.parser.parse(token.tokens as Tokens.Generic[]);
      const match = /^<p>\[!([a-zA-Z]+)\][+-]?[ \t]*([^\n<]*)(?:<br>)?\n?/.exec(body);

      if (!match) {
        return `<blockquote>\n${body}</blockquote>\n`;
      }

      const kind = match[1]!.toLowerCase();
      const type = CALLOUT_TYPES.includes(kind) ? kind : "note";
      const title = match[2]!.trim() || kind.charAt(0).toUpperCase() + kind.slice(1);
      const rest = body.slice(match[0].length).replace(/^\s*<\/p>/, "<p>").replace(/^<p>\s*<\/p>/, "");

      return `<div class="callout callout-${type}"><div class="callout-title">${escapeHtml(title)}</div><div class="callout-body">${rest.startsWith("<p>") || rest === "" ? rest : `<p>${rest}`}</div></div>\n`;
    },
    html(token: Tokens.HTML | Tokens.Tag) {
      // Raw HTML in notes is shown as text, not interpreted.
      return escapeHtml(token.text);
    }
  }
});

let hooksInstalled = false;

function isAllowedLink(href: string) {
  return /^(https?:|mailto:|#)/i.test(href.trim());
}

function isAllowedImage(src: string) {
  const value = src.trim();
  return /^https:\/\//i.test(value) || (value.startsWith("/") && !value.startsWith("//"));
}

function installHooks() {
  if (hooksInstalled) return;
  hooksInstalled = true;

  DOMPurify.addHook("afterSanitizeAttributes", (node) => {
    if (node instanceof HTMLAnchorElement) {
      const href = node.getAttribute("href");
      if (href !== null && !isAllowedLink(href)) {
        node.removeAttribute("href");
      } else if (href !== null && !href.startsWith("#")) {
        node.setAttribute("target", "_blank");
        node.setAttribute("rel", "noopener noreferrer");
      }
    }

    if (node instanceof HTMLImageElement) {
      const src = node.getAttribute("src");
      if (src === null || !isAllowedImage(src)) {
        node.remove();
      } else {
        node.setAttribute("referrerpolicy", "no-referrer");
        node.setAttribute("loading", "lazy");
      }
    }

    if (node instanceof HTMLInputElement && node.getAttribute("type") !== "checkbox") {
      node.remove();
    }
  });
}

const ALLOWED_TAGS = [
  "a", "p", "br", "hr", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "li", "blockquote",
  "pre", "code", "em", "strong", "del", "table", "thead", "tbody", "tr", "th", "td", "img",
  "input", "div", "span"
];
const ALLOWED_ATTR = [
  "href", "src", "alt", "title", "class", "type", "checked", "data-wikilink",
  "data-wikilink-broken", "data-tag", "data-task-index", "align", "start"
];

/** Counts checkboxes in output order so the preview can map a click back to the source. */
function numberTasks(html: string) {
  let index = 0;

  return html.replace(/<input\b[^>]*type="checkbox"[^>]*>/g, (tag) => {
    const checked = /\bchecked\b/.test(tag);
    const next = `<input type="checkbox" data-task-index="${index}"${checked ? " checked" : ""}>`;
    index += 1;
    return next;
  });
}

export function renderVaultMarkdown(source: string, index: TitleIndex): string {
  installHooks();
  activeIndex = index;
  const html = marked.parse(source, { async: false });

  return DOMPurify.sanitize(numberTasks(html), {
    ALLOWED_TAGS,
    ALLOWED_ATTR,
    ALLOW_DATA_ATTR: false
  });
}
