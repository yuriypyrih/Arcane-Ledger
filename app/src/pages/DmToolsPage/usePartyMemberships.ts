import { useEffect } from "react";
import { isApiOfflineError } from "../../api/client";
import { listMyPartyMemberships } from "../../api/partyGroups";
import {
  setPartyMemberships,
  setPartyMembershipsError,
  setPartyMembershipsLoading,
  store,
  useAppDispatch,
  useAppSelector
} from "../../store";
import { getDmToolsApiErrorMessage } from "./dmToolsApiErrors";

export function usePartyMemberships() {
  const dispatch = useAppDispatch();
  const authStatus = useAppSelector((state) => state.auth.status);
  const authUserId = useAppSelector((state) => state.auth.user?.id ?? null);
  const sessionVerified = useAppSelector((state) => state.auth.sessionVerified);
  const sessionGeneration = useAppSelector((state) => state.auth.sessionGeneration);
  const membershipsOwnerId = useAppSelector((state) => state.dmTools.membershipsOwnerId);

  useEffect(() => {
    if (authStatus !== "authenticated" || !authUserId) {
      dispatch(setPartyMemberships({ memberships: [], ownerId: null }));
      return;
    }

    if (membershipsOwnerId && membershipsOwnerId !== authUserId) {
      dispatch(setPartyMemberships({ memberships: [], ownerId: null }));
      return;
    }

    if (!sessionVerified || membershipsOwnerId === authUserId) return;

    const controller = new AbortController();
    let requestPending = false;
    let retryWhenAvailable = false;

    function isCurrentSession() {
      return (
        !controller.signal.aborted && store.getState().auth.sessionGeneration === sessionGeneration
      );
    }

    async function loadMemberships() {
      if (requestPending || !isCurrentSession()) return;

      requestPending = true;
      retryWhenAvailable = false;
      dispatch(setPartyMembershipsLoading());

      try {
        const { memberships } = await listMyPartyMemberships({
          signal: controller.signal,
          suppressFailureToast: true
        });
        if (isCurrentSession()) {
          dispatch(setPartyMemberships({ memberships, ownerId: authUserId }));
        }
      } catch (error) {
        if (isCurrentSession()) {
          retryWhenAvailable = isApiOfflineError(error);
          dispatch(
            setPartyMembershipsError(
              getDmToolsApiErrorMessage(error, "Unable to load party memberships.")
            )
          );
        }
      } finally {
        requestPending = false;
      }
    }

    function retryMemberships() {
      if (retryWhenAvailable && navigator.onLine && document.visibilityState === "visible") {
        void loadMemberships();
      }
    }

    void loadMemberships();
    window.addEventListener("online", retryMemberships);
    window.addEventListener("focus", retryMemberships);
    document.addEventListener("visibilitychange", retryMemberships);

    return () => {
      controller.abort();
      window.removeEventListener("online", retryMemberships);
      window.removeEventListener("focus", retryMemberships);
      document.removeEventListener("visibilitychange", retryMemberships);
    };
  }, [authStatus, authUserId, dispatch, membershipsOwnerId, sessionGeneration, sessionVerified]);
}
