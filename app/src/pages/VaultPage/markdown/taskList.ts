const TASK_MARKER = /^([ \t]*(?:[-*+]|\d+[.)])[ \t]+\[)([ xX])(\](?:\s|$))/;
const FENCE = /^[ \t]{0,3}(```+|~~~+)/;

/** Locates the Nth task-list marker in the source, skipping fenced code blocks. */
function findTaskMarkers(source: string): Array<{ checkIndex: number; checked: boolean }> {
  const markers: Array<{ checkIndex: number; checked: boolean }> = [];
  let offset = 0;
  let fence: string | null = null;

  for (const line of source.split("\n")) {
    const fenceMatch = FENCE.exec(line);

    if (fence) {
      if (fenceMatch && fenceMatch[1]!.startsWith(fence[0]!) && fenceMatch[1]!.length >= fence.length) {
        fence = null;
      }
    } else if (fenceMatch) {
      fence = fenceMatch[1]!;
    } else {
      const match = TASK_MARKER.exec(line);
      if (match) {
        markers.push({
          checkIndex: offset + match[1]!.length,
          checked: match[2] !== " "
        });
      }
    }

    offset += line.length + 1;
  }

  return markers;
}

/**
 * Flips the Nth checklist item in markdown source. Returns null when the item is not where the
 * preview said it was (for example the text changed meanwhile), so the caller never edits the
 * wrong line.
 */
export function toggleTaskInSource(
  source: string,
  taskIndex: number,
  expectedChecked: boolean
): string | null {
  const marker = findTaskMarkers(source)[taskIndex];

  if (!marker || marker.checked !== expectedChecked) {
    return null;
  }

  return `${source.slice(0, marker.checkIndex)}${expectedChecked ? " " : "x"}${source.slice(marker.checkIndex + 1)}`;
}
