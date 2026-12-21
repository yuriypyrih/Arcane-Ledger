import { useEffect, useRef } from "react";
import { getApiBaseUrl } from "../../api/baseUrl";

// One event stream per browser tab, shared by every hook that listens. Events are only
// hints: listeners refetch their own data, nothing is read from the event itself.
const listeners = new Set<() => void>();
let source: EventSource | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
const RETRY_AFTER_CLOSE_MS = 15_000;

function notifyAll() {
  listeners.forEach((listener) => listener());
}

function openStream() {
  const baseUrl = getApiBaseUrl();

  if (source || !baseUrl || typeof EventSource === "undefined") {
    return;
  }

  const stream = new EventSource(new URL("sessions/events", baseUrl).toString(), {
    withCredentials: true
  });

  source = stream;
  // "ready" also fires after an automatic reconnect, so missed changes are caught up.
  stream.addEventListener("ready", notifyAll);
  stream.addEventListener("realtime", notifyAll);
  stream.onerror = () => {
    // The browser reconnects by itself unless the server refused (for example 401 or 429).
    if (stream.readyState === EventSource.CLOSED) {
      source = null;
      retryTimer = setTimeout(() => {
        retryTimer = null;
        if (listeners.size > 0) {
          openStream();
        }
      }, RETRY_AFTER_CLOSE_MS);
    }
  };
}

function closeStream() {
  source?.close();
  source = null;

  if (retryTimer) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
}

export function subscribeToSessionEvents(listener: () => void) {
  listeners.add(listener);
  openStream();

  return () => {
    listeners.delete(listener);

    if (listeners.size === 0) {
      closeStream();
    }
  };
}

/** Calls `onChange` (debounced) whenever the server says sessions changed. */
export function useSessionEvents(onChange: () => void, enabled = true) {
  const callback = useRef(onChange);

  callback.current = onChange;

  useEffect(() => {
    if (!enabled) {
      return undefined;
    }

    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsubscribe = subscribeToSessionEvents(() => {
      if (timer) {
        clearTimeout(timer);
      }

      timer = setTimeout(() => callback.current(), 250);
    });

    return () => {
      unsubscribe();

      if (timer) {
        clearTimeout(timer);
      }
    };
  }, [enabled]);
}
