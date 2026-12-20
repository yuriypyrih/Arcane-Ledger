import { useEffect, useRef } from "react";
import { useLocation } from "react-router-dom";

const SCROLL_THRESHOLD_PX = 8;

function getScrollY() {
  // Ignore elastic overscroll at either end of the page.
  const root = document.documentElement;
  return Math.max(0, Math.min(window.scrollY, root.scrollHeight - root.clientHeight));
}

export function useAutoHideHeader(isLoading: boolean) {
  const headerRef = useRef<HTMLElement>(null);
  const { pathname } = useLocation();

  useEffect(() => {
    const header = headerRef.current;
    // Cleanup reveals the header. Resume from the current scroll position after loading.
    if (!header || isLoading) return;

    let anchorY = getScrollY();

    const handleScroll = () => {
      const y = getScrollY();
      // Measure from the last turning point so slow scrolling still counts.
      if (header.hasAttribute("data-scrolled-down")) {
        anchorY = Math.max(anchorY, y);
        if (y > 0 && anchorY - y < SCROLL_THRESHOLD_PX) return;
      } else {
        anchorY = Math.min(anchorY, y);
        if (y <= header.offsetHeight || y - anchorY < SCROLL_THRESHOLD_PX) return;
      }

      header.toggleAttribute("data-scrolled-down");
      anchorY = y;
    };

    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", handleScroll);
      header.removeAttribute("data-scrolled-down");
    };
  }, [pathname, isLoading]);

  return headerRef;
}
