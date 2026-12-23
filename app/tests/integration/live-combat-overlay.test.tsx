import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { clearMyCombat } from "../../src/liveCombat/combatStore";
import LiveCombatOverlay from "../../src/liveCombat/LiveCombatOverlay";
import { clearAuthSession, restoreOfflineAuthUser, setAuthenticatedUser, store } from "../../src/store";

const mocks = vi.hoisted(() => ({
  getMyCombat: vi.fn(),
  submitInitiative: vi.fn(),
  hint: { current: null as null | (() => void) }
}));

vi.mock("../../src/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/api")>()),
  getMyCombat: mocks.getMyCombat,
  submitInitiative: mocks.submitInitiative
}));
vi.mock("../../src/pages/SessionsPage/sessionEvents", () => ({
  useSessionEvents: (onHint: () => void, enabled: boolean) => {
    mocks.hint.current = enabled ? onHint : null;
  }
}));

const user = {
  id: "u1",
  email: "ana@example.test",
  nickname: "Ana",
  role: "user" as const,
  emailVerifiedAt: null,
  createdAt: null,
  lastFeedback: null
};
const prompt = { campaignId: "c1", campaignName: "Demo Campaign", characterId: "ch1", characterName: "Anariel" };

function renderAt(path: string) {
  return render(
    <Provider store={store}>
      <MemoryRouter initialEntries={[path]}>
        <LiveCombatOverlay />
      </MemoryRouter>
    </Provider>
  );
}

beforeEach(() => {
  mocks.getMyCombat.mockReset();
  mocks.submitInitiative.mockReset();
  mocks.hint.current = null;
  clearMyCombat();
  store.dispatch(setAuthenticatedUser(user));
});

describe("live combat overlay: roll prompt", () => {
  it("asks for initiative anywhere in the app and says the result goes straight into the order", async () => {
    mocks.getMyCombat.mockResolvedValue({ prompts: [prompt], yourTurn: [] });
    renderAt("/sessions");

    const dialog = await screen.findByRole("dialog", { name: "Roll initiative" });

    expect(dialog).toHaveTextContent("Demo Campaign started an encounter");
    expect(dialog).toHaveTextContent("Anariel");
    expect(dialog).toHaveTextContent("straight into the initiative order");
    expect(dialog).not.toHaveTextContent("approval");
  });

  it("counts characters that are still waiting", async () => {
    mocks.getMyCombat.mockResolvedValue({
      prompts: [prompt, { ...prompt, characterId: "ch2", characterName: "Bram" }],
      yourTurn: []
    });
    renderAt("/sessions");

    expect(await screen.findByText(/2 characters waiting/)).toBeInTheDocument();
  });

  it("stays out of the way on a character sheet, which shows its own prompt", async () => {
    mocks.getMyCombat.mockResolvedValue({ prompts: [prompt], yourTurn: [] });
    renderAt("/characters/12");

    await waitFor(() => expect(mocks.getMyCombat).toHaveBeenCalled());
    expect(screen.queryByRole("dialog", { name: "Roll initiative" })).toBeNull();
  });

  it("still asks on the new-character page, which is not a sheet", async () => {
    mocks.getMyCombat.mockResolvedValue({ prompts: [prompt], yourTurn: [] });
    renderAt("/characters/new");

    expect(await screen.findByRole("dialog", { name: "Roll initiative" })).toBeInTheDocument();
  });

  it("sends a whole number, refreshes, and refuses anything else without calling the server", async () => {
    mocks.getMyCombat.mockResolvedValue({ prompts: [prompt], yourTurn: [] });
    mocks.submitInitiative.mockResolvedValue(undefined);
    renderAt("/sessions");
    const input = await screen.findByPlaceholderText("Total");
    const send = screen.getByRole("button", { name: /send|submit/i });

    fireEvent.change(input, { target: { value: "abc" } });
    fireEvent.click(send);
    expect(await screen.findByText("Enter your initiative as a whole number.")).toBeInTheDocument();
    fireEvent.change(input, { target: { value: "3.5" } });
    fireEvent.click(send);
    expect(mocks.submitInitiative).not.toHaveBeenCalled();

    mocks.getMyCombat.mockResolvedValue({ prompts: [], yourTurn: [] });
    fireEvent.change(input, { target: { value: "17" } });
    fireEvent.click(send);

    await waitFor(() =>
      expect(mocks.submitInitiative).toHaveBeenCalledWith("c1", "ch1", 17, { suppressFailureToast: true })
    );
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Roll initiative" })).toBeNull());
  });

  it("shows a message and keeps the prompt when the number is rejected", async () => {
    mocks.getMyCombat.mockResolvedValue({ prompts: [prompt], yourTurn: [] });
    mocks.submitInitiative.mockRejectedValue(new Error("nope"));
    renderAt("/sessions");

    fireEvent.change(await screen.findByPlaceholderText("Total"), { target: { value: "500" } });
    fireEvent.click(screen.getByRole("button", { name: /send|submit/i }));

    expect(await screen.findByText(/could not be sent/)).toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Roll initiative" })).toBeInTheDocument();
  });
});

describe("live combat overlay: your turn", () => {
  const turn = { ...prompt, round: 3 };

  it("announces the turn once, vibrates once and can be dismissed", async () => {
    const vibrate = vi.fn();
    vi.stubGlobal("navigator", { ...navigator, vibrate });
    mocks.getMyCombat.mockResolvedValue({ prompts: [], yourTurn: [turn] });
    renderAt("/sessions");

    expect(await screen.findByText("Your turn, Anariel")).toBeInTheDocument();
    expect(screen.getByText("Demo Campaign · Round 3")).toBeInTheDocument();
    expect(vibrate).toHaveBeenCalledTimes(1);

    await act(async () => mocks.hint.current?.());
    expect(vibrate).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Got it" }));
    expect(screen.queryByText("Your turn, Anariel")).toBeNull();
  });

  it("announces the next turn again after the turn has passed", async () => {
    const vibrate = vi.fn();
    vi.stubGlobal("navigator", { ...navigator, vibrate });
    mocks.getMyCombat.mockResolvedValueOnce({ prompts: [], yourTurn: [turn] });
    renderAt("/sessions");
    await screen.findByText("Your turn, Anariel");

    mocks.getMyCombat.mockResolvedValueOnce({ prompts: [], yourTurn: [] });
    await act(async () => mocks.hint.current?.());
    await waitFor(() => expect(screen.queryByText("Your turn, Anariel")).toBeNull());

    mocks.getMyCombat.mockResolvedValueOnce({ prompts: [], yourTurn: [{ ...turn, round: 4 }] });
    await act(async () => mocks.hint.current?.());

    expect(await screen.findByText("Demo Campaign · Round 4")).toBeInTheDocument();
    expect(vibrate).toHaveBeenCalledTimes(2);
  });

  it("keeps the last known prompt when a refresh fails", async () => {
    mocks.getMyCombat.mockResolvedValueOnce({ prompts: [prompt], yourTurn: [] });
    renderAt("/sessions");
    await screen.findByRole("dialog", { name: "Roll initiative" });

    mocks.getMyCombat.mockRejectedValueOnce(new Error("offline"));
    await act(async () => mocks.hint.current?.());

    expect(screen.getByRole("dialog", { name: "Roll initiative" })).toBeInTheDocument();
  });
});

describe("live combat overlay: signed-out and unverified sessions", () => {
  it("shows nothing and asks the server nothing for a guest", () => {
    store.dispatch(clearAuthSession());
    renderAt("/sessions");

    expect(mocks.getMyCombat).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("waits until the saved session is verified before asking", () => {
    store.dispatch(restoreOfflineAuthUser(user));
    renderAt("/sessions");

    expect(mocks.getMyCombat).not.toHaveBeenCalled();
  });

  it("forgets the prompt when the player signs out", async () => {
    mocks.getMyCombat.mockResolvedValue({ prompts: [prompt], yourTurn: [] });
    renderAt("/sessions");
    await screen.findByRole("dialog", { name: "Roll initiative" });

    await act(async () => {
      store.dispatch(clearAuthSession());
    });

    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Roll initiative" })).toBeNull());
  });
});
