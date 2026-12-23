import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Provider } from "react-redux";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiRequestFailedError, type TableViewData } from "../../src/api";
import TablePage from "../../src/pages/TablePage/TablePage";
import { clearAuthSession, setAuthenticatedUser, store } from "../../src/store";

const mocks = vi.hoisted(() => ({
  getTableView: vi.fn(),
  hint: { current: null as null | (() => void) }
}));

vi.mock("../../src/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/api")>()),
  getTableView: mocks.getTableView
}));
// The real hook opens an event stream. Tests fire the "something changed" hint by hand.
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

const partyMember = (id: string, name: string, initiative: number, extra = {}) => ({
  participantId: id,
  kind: "party-member",
  characterId: id,
  ownerId: "u1",
  initiative,
  avatar: null,
  summary: { name, species: "Human", className: "Fighter" },
  statBlock: {
    name,
    armorClass: 17,
    passivePerception: 12,
    currentHitPoints: 19,
    hitPoints: 28,
    temporaryHitPoints: 0,
    magicTemporaryHitPoints: 0,
    resistances: ["Fire"],
    immunities: [],
    conditionImmunities: [],
    vulnerabilities: ["Cold"]
  },
  ...extra
});

const goblin = (id: string, initiative: number) => ({
  participantId: id,
  kind: "creature",
  initiative,
  groupId: null,
  creature: { id, name: `Goblin ${id}`, type: "humanoid", vitalityStatusLabel: "Bloodied" }
});

function view(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    campaign: { id: "camp1", name: "Demo Campaign" },
    viewerRole: "player",
    session: { id: "s1", title: "The Sunken Crypt" },
    picture: null,
    tracker: {
      status: { state: "valid" },
      preparedEncounterName: "Goblin Ambush",
      roundNumber: 2,
      activeParticipantId: "ana",
      initiativeOrder: [partyMember("ana", "Anariel", 18), goblin("g1", 12), partyMember("ben", "Bram", 8)]
    },
    ...overrides
  } as unknown as TableViewData;
}

function renderTable() {
  return render(
    <Provider store={store}>
      <MemoryRouter initialEntries={["/table/camp1"]}>
        <Routes>
          <Route path="/table/:campaignId" element={<TablePage />} />
        </Routes>
      </MemoryRouter>
    </Provider>
  );
}

beforeEach(() => {
  mocks.getTableView.mockReset();
  mocks.hint.current = null;
  store.dispatch(setAuthenticatedUser(user));
});

describe("table view page", () => {
  it("asks a signed-out visitor to log in and loads nothing", () => {
    store.dispatch(clearAuthSession());
    renderTable();

    expect(screen.getByRole("link", { name: "Log in" })).toBeInTheDocument();
    expect(mocks.getTableView).not.toHaveBeenCalled();
  });

  it("shows the order with the active turn, the round and who is next", async () => {
    mocks.getTableView.mockResolvedValue(view());
    renderTable();

    expect(await screen.findByRole("heading", { name: "Goblin Ambush" })).toBeInTheDocument();
    const list = screen.getByRole("list", { name: "Initiative order" });
    const cards = within(list).getAllByRole("listitem");

    expect(cards).toHaveLength(3);
    expect(cards[0]).toHaveAttribute("aria-current", "true");
    expect(cards[1]).not.toHaveAttribute("aria-current");
    expect(within(cards[0]!).getByText("Acting now")).toBeInTheDocument();
    expect(screen.getByText("Round").parentElement).toHaveTextContent("Round2");
    expect(screen.getByText("Next")).toBeInTheDocument();
    expect(screen.getByText("Demo Campaign · The Sunken Crypt")).toBeInTheDocument();
  });

  it("shows numbers and defenses for allies and only a label for a hidden creature", async () => {
    mocks.getTableView.mockResolvedValue(view());
    renderTable();

    const list = await screen.findByRole("list", { name: "Initiative order" });
    const [ally, foe] = within(list).getAllByRole("listitem");

    expect(within(ally!).getByText("19 / 28 HP")).toBeInTheDocument();
    expect(within(ally!).getByText("17")).toBeInTheDocument();
    expect(within(ally!).getByText("Cold")).toBeInTheDocument();
    expect(within(ally!).getByText("Fire")).toBeInTheDocument();
    expect(within(foe!).getByText("Bloodied")).toBeInTheDocument();
    expect(within(foe!).queryByText(/HP/)).toBeNull();
    expect(within(foe!).queryByText("AC")).toBeNull();
    expect(within(foe!).queryByText("Vulnerable")).toBeNull();
  });

  it("waits for combat and shows nothing when no encounter is running", async () => {
    mocks.getTableView.mockResolvedValue(view({ tracker: null, session: null }));
    renderTable();

    expect(await screen.findByText(/No encounter in progress/)).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Initiative order" })).toBeNull();
    expect(screen.getByRole("heading", { name: "Demo Campaign" })).toBeInTheDocument();
  });

  it("waits for initiative when the order is empty", async () => {
    const empty = view();
    (empty.tracker as unknown as { initiativeOrder: unknown[] }).initiativeOrder = [];
    mocks.getTableView.mockResolvedValue(empty);
    renderTable();

    expect(await screen.findByText("Waiting for initiative…")).toBeInTheDocument();
  });

  it("covers the screen with the GM's picture without leaking the page address to its host", async () => {
    mocks.getTableView.mockResolvedValue(
      view({ picture: { id: "p1", url: "https://img.example.com/map.png", title: "Dock Ward", host: "img.example.com" } })
    );
    renderTable();

    const overlay = await screen.findByRole("img", { name: "Dock Ward" });
    const image = overlay.querySelector("img");

    expect(image).toHaveAttribute("src", "https://img.example.com/map.png");
    expect(image).toHaveAttribute("referrerpolicy", "no-referrer");
    expect(within(overlay).getByText("Dock Ward")).toBeInTheDocument();
  });

  it("says where a picture failed to load instead of showing a broken image", async () => {
    mocks.getTableView.mockResolvedValue(
      view({ picture: { id: "p1", url: "https://img.example.com/gone.png", title: "", host: "img.example.com" } })
    );
    renderTable();

    const overlay = await screen.findByRole("img", { name: "Picture shown by the GM" });
    fireEvent.error(overlay.querySelector("img")!);

    expect(await screen.findByText(/could not be loaded from img\.example\.com/)).toBeInTheDocument();
    expect(overlay.querySelector("img")).toBeNull();
  });

  it("refetches when the server reports a change and shows the new turn", async () => {
    mocks.getTableView.mockResolvedValueOnce(view());
    renderTable();
    await screen.findByRole("list", { name: "Initiative order" });

    const next = view();
    (next.tracker as unknown as { activeParticipantId: string; roundNumber: number }).activeParticipantId = "g1";
    (next.tracker as unknown as { roundNumber: number }).roundNumber = 3;
    mocks.getTableView.mockResolvedValueOnce(next);
    await act(async () => mocks.hint.current?.());

    await waitFor(() => expect(screen.getByText("Round").parentElement).toHaveTextContent("Round3"));
    const cards = within(screen.getByRole("list", { name: "Initiative order" })).getAllByRole("listitem");

    expect(cards[1]).toHaveAttribute("aria-current", "true");
    expect(cards[0]).not.toHaveAttribute("aria-current");
    expect(mocks.getTableView).toHaveBeenCalledTimes(2);
  });

  it("keeps showing the last view when a refresh fails", async () => {
    mocks.getTableView.mockResolvedValueOnce(view());
    renderTable();
    await screen.findByRole("list", { name: "Initiative order" });

    mocks.getTableView.mockRejectedValueOnce(new Error("offline"));
    await act(async () => mocks.hint.current?.());

    expect(screen.getByRole("list", { name: "Initiative order" })).toBeInTheDocument();
  });

  it("tells an outsider the view is not available, and reports other failures separately", async () => {
    mocks.getTableView.mockRejectedValue(new ApiRequestFailedError("not found", { status: 404 }));
    const { unmount } = renderTable();

    expect(await screen.findByText("This table view is not available to you.")).toBeInTheDocument();
    unmount();

    mocks.getTableView.mockRejectedValue(new ApiRequestFailedError("boom", { status: 500 }));
    renderTable();

    expect(await screen.findByText("The table view could not be loaded.")).toBeInTheDocument();
  });
});
