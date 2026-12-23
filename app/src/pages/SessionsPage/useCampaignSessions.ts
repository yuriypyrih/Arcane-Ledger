import { useCallback, useEffect, useState } from "react";
import { listCampaignSessions, type SessionRecord } from "../../api";
import { useSessionEvents } from "./sessionEvents";

export function useCampaignSessions(campaignId: string | null) {
  const [sessions, setSessions] = useState<SessionRecord[]>([]);
  const [loading, setLoading] = useState(Boolean(campaignId));
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!campaignId) {
      setSessions([]);
      setLoading(false);

      return;
    }

    try {
      const result = await listCampaignSessions(campaignId, { suppressFailureToast: true });

      setSessions(result.sessions);
      setError(null);
    } catch {
      setError("Sessions could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, [campaignId]);

  useEffect(() => {
    setLoading(true);
    void load();
  }, [load]);

  useSessionEvents(() => void load(), Boolean(campaignId));

  return { sessions, loading, error, reload: load };
}
