const COPIED_PROPERTIES = [
  "boxSizing", "width", "overflowX", "overflowY", "borderTopWidth", "borderRightWidth",
  "borderBottomWidth", "borderLeftWidth", "paddingTop", "paddingRight", "paddingBottom",
  "paddingLeft", "fontStyle", "fontVariant", "fontWeight", "fontSize", "lineHeight",
  "fontFamily", "textAlign", "textTransform", "textIndent", "letterSpacing", "wordSpacing",
  "tabSize", "whiteSpace", "wordBreak", "overflowWrap"
] as const;

/** Pixel position of a character inside a textarea, relative to the textarea's own box. */
export function getCaretCoordinates(textarea: HTMLTextAreaElement, index: number) {
  const mirror = document.createElement("div");
  const style = window.getComputedStyle(textarea);

  for (const property of COPIED_PROPERTIES) {
    mirror.style[property] = style[property];
  }

  mirror.style.position = "absolute";
  mirror.style.visibility = "hidden";
  mirror.style.whiteSpace = "pre-wrap";
  mirror.style.overflow = "hidden";
  mirror.textContent = textarea.value.slice(0, index);
  const marker = document.createElement("span");
  marker.textContent = textarea.value.slice(index) || ".";
  mirror.appendChild(marker);
  document.body.appendChild(mirror);

  const lineHeight = Number.parseFloat(style.lineHeight) || Number.parseFloat(style.fontSize) * 1.4;
  const result = {
    top: marker.offsetTop - textarea.scrollTop + lineHeight,
    left: marker.offsetLeft - textarea.scrollLeft
  };
  document.body.removeChild(mirror);

  return result;
}
