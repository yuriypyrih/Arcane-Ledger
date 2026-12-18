import { useEffect, useState } from "react";
import { isApiAbortError } from "../../../api/client";
import { getVaultGraph, type GraphQuery, type VaultGraph } from "../../../api/vault";

/** Fetches `/graph` for a query and refetches when the query changes. */
export function useVaultGraph(campaignId: string, query: GraphQuery, enabled = true, reloadKey = 0) {
  const [graph, setGraph] = useState<VaultGraph | null>(null);
  const [status, setStatus] = useState<"idle" | "loading" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const queryKey = JSON.stringify(query);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    const controller = new AbortController();
    setStatus("loading");
    getVaultGraph(campaignId, JSON.parse(queryKey) as GraphQuery, { suppressFailureToast: true, signal: controller.signal })
      .then((result) => {
        if (cancelled) return;
        setGraph(result);
        setError(null);
        setStatus("idle");
      })
      .catch((caught) => {
        if (cancelled || isApiAbortError(caught)) return;
        setError(caught instanceof Error ? caught.message : "The graph could not be loaded.");
        setStatus("error");
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [campaignId, enabled, queryKey, reloadKey]);

  return { graph, status, error };
}
