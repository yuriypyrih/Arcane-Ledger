/** Pure text edits for the markdown editor. Each returns the replacement and the new selection. */

export type TextEdit = {
  from: number;
  to: number;
  insert: string;
  selectFrom: number;
  selectTo: number;
};

type Selection = { value: string; start: number; end: number };

function lineStart(value: string, index: number) {
  return value.lastIndexOf("\n", index - 1) + 1;
}

function lineEnd(value: string, index: number) {
  const end = value.indexOf("\n", index);
  return end === -1 ? value.length : end;
}

export function wrapSelection(sel: Selection, before: string, after: string, placeholder: string): TextEdit {
  const selected = sel.value.slice(sel.start, sel.end);
  const alreadyWrapped =
    selected.length === 0 &&
    sel.value.slice(sel.start - before.length, sel.start) === before &&
    sel.value.slice(sel.end, sel.end + after.length) === after;

  if (alreadyWrapped) {
    return {
      from: sel.start - before.length,
      to: sel.end + after.length,
      insert: "",
      selectFrom: sel.start - before.length,
      selectTo: sel.start - before.length
    };
  }

  if (
    selected.startsWith(before) &&
    selected.endsWith(after) &&
    selected.length >= before.length + after.length
  ) {
    const inner = selected.slice(before.length, selected.length - after.length);
    return { from: sel.start, to: sel.end, insert: inner, selectFrom: sel.start, selectTo: sel.start + inner.length };
  }

  const text = selected || placeholder;
  return {
    from: sel.start,
    to: sel.end,
    insert: `${before}${text}${after}`,
    selectFrom: sel.start + before.length,
    selectTo: sel.start + before.length + text.length
  };
}

/** Adds or removes a prefix on every selected line. `matcher` recognizes an existing prefix to swap. */
export function toggleLinePrefix(sel: Selection, prefix: string, matcher: RegExp): TextEdit {
  const start = lineStart(sel.value, sel.start);
  const end = lineEnd(sel.value, sel.end);
  const lines = sel.value.slice(start, end).split("\n");
  const allHave = lines.every((line) => line.startsWith(prefix));
  const next = lines.map((line) => {
    if (allHave) return line.slice(prefix.length);
    return `${prefix}${line.replace(matcher, "")}`;
  });
  const insert = next.join("\n");

  return { from: start, to: end, insert, selectFrom: start, selectTo: start + insert.length };
}

export function setHeading(sel: Selection, level: number): TextEdit {
  const start = lineStart(sel.value, sel.start);
  const end = lineEnd(sel.value, sel.start);
  const line = sel.value.slice(start, end);
  const current = /^(#{1,6})\s+/.exec(line);
  const prefix = "#".repeat(level) + " ";
  const body = line.replace(/^#{1,6}\s+/, "");
  const insert = current && current[1]!.length === level ? body : `${prefix}${body}`;

  return { from: start, to: end, insert, selectFrom: start + insert.length, selectTo: start + insert.length };
}

export function insertBlock(sel: Selection, block: string, cursorOffset?: { from: number; to: number }): TextEdit {
  const before = sel.start > 0 && sel.value[sel.start - 1] !== "\n" ? "\n\n" : sel.start > 0 && sel.value[sel.start - 2] !== "\n" ? "\n" : "";
  const after = sel.end < sel.value.length && sel.value[sel.end] !== "\n" ? "\n" : "";
  const insert = `${before}${block}${after}`;
  const base = sel.start + before.length;

  return {
    from: sel.start,
    to: sel.end,
    insert,
    selectFrom: base + (cursorOffset?.from ?? block.length),
    selectTo: base + (cursorOffset?.to ?? block.length)
  };
}

export function codeBlock(sel: Selection): TextEdit {
  const selected = sel.value.slice(sel.start, sel.end);
  const block = `\`\`\`\n${selected}\n\`\`\``;
  return insertBlock(sel, block, { from: 4, to: 4 + selected.length });
}

export function table(sel: Selection): TextEdit {
  const block = "| Column | Column |\n| --- | --- |\n|  |  |";
  return insertBlock(sel, block, { from: 2, to: 8 });
}

export function callout(sel: Selection): TextEdit {
  const selected = sel.value.slice(sel.start, sel.end);
  const body = (selected || "Text").split("\n").map((line) => `> ${line}`).join("\n");
  const block = `> [!note] Title\n${body}`;
  return insertBlock(sel, block, { from: 9, to: 14 });
}

export function image(sel: Selection): TextEdit {
  const alt = sel.value.slice(sel.start, sel.end) || "description";
  const insert = `![${alt}](https://)`;
  const urlStart = sel.start + insert.length - 9;
  return { from: sel.start, to: sel.end, insert, selectFrom: urlStart + 8, selectTo: urlStart + 8 };
}

const LIST_LINE = /^(\s*)([-*+]|\d+[.)])(\s+)(\[[ xX]\]\s+)?/;

/** Enter inside a list continues it; Enter on an empty item ends it. Returns null when not in a list. */
export function continueList(sel: Selection): TextEdit | null {
  if (sel.start !== sel.end) return null;
  const start = lineStart(sel.value, sel.start);
  const line = sel.value.slice(start, lineEnd(sel.value, sel.start));
  const match = LIST_LINE.exec(line);
  if (!match || sel.start - start < match[0].length) return null;

  const [full, indent, marker, space, task] = match as unknown as [string, string, string, string, string | undefined];

  if (line.slice(full.length).trim() === "") {
    return { from: start, to: start + line.length, insert: "", selectFrom: start, selectTo: start };
  }

  const numeric = /^(\d+)([.)])$/.exec(marker);
  const nextMarker = numeric ? `${Number(numeric[1]) + 1}${numeric[2]}` : marker;
  const insert = `\n${indent}${nextMarker}${space}${task ? "[ ] " : ""}`;

  return { from: sel.start, to: sel.end, insert, selectFrom: sel.start + insert.length, selectTo: sel.start + insert.length };
}

/** Tab / Shift+Tab on a list line changes its depth. Returns null when not in a list. */
export function indentListLine(sel: Selection, outdent: boolean): TextEdit | null {
  const start = lineStart(sel.value, sel.start);
  const line = sel.value.slice(start, lineEnd(sel.value, sel.start));
  if (!LIST_LINE.test(line)) return null;

  if (outdent) {
    const removed = /^( {1,2}|\t)/.exec(line)?.[0].length ?? 0;
    if (removed === 0) return { from: sel.start, to: sel.start, insert: "", selectFrom: sel.start, selectTo: sel.start };
    return { from: start, to: start + removed, insert: "", selectFrom: Math.max(start, sel.start - removed), selectTo: Math.max(start, sel.end - removed) };
  }

  return { from: start, to: start, insert: "  ", selectFrom: sel.start + 2, selectTo: sel.end + 2 };
}

/** The `[[query` being typed before the caret, if any. */
export function findWikiQuery(value: string, caret: number): { start: number; query: string } | null {
  const lineBegin = lineStart(value, caret);
  const before = value.slice(lineBegin, caret);
  const open = before.lastIndexOf("[[");
  if (open === -1) return null;
  const query = before.slice(open + 2);
  if (query.includes("]") || query.includes("|") || query.includes("#")) return null;
  if (before[open - 1] === "\\") return null;

  return { start: lineBegin + open, query };
}
