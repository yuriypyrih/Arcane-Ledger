import { describe, expect, it, vi } from "vitest";
import { AppError } from "../src/errors/AppError";
import { publishCampaignEvent } from "../src/services/campaignEventBus";
import {
  getPictureHost,
  normalizePictureTitle,
  normalizePictureUrl
} from "../src/services/tablePictureInput";

const publishSessionChanged = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock("../src/services/sessionRealtime", () => ({ publishSessionChanged }));

function rejection(action: () => unknown) {
  try {
    action();
  } catch (error) {
    return error as AppError;
  }

  throw new Error("Expected the call to be rejected.");
}

describe("picture links", () => {
  it("accepts a public https link and keeps its path, query and port", () => {
    expect(normalizePictureUrl("https://images.example.com/maps/dock.png?size=large")).toEqual({
      url: "https://images.example.com/maps/dock.png?size=large",
      host: "images.example.com"
    });
    expect(normalizePictureUrl("https://cdn.example.com:8443/a.png").host).toBe("cdn.example.com");
  });

  it("trims surrounding spaces and lowercases the host", () => {
    expect(normalizePictureUrl("  HTTPS://Images.EXAMPLE.com/Map.PNG  ")).toEqual({
      url: "https://images.example.com/Map.PNG",
      host: "images.example.com"
    });
  });

  it("allows exactly 2048 characters and refuses one more", () => {
    const base = "https://example.com/";
    const exact = base + "a".repeat(2048 - base.length);

    expect(normalizePictureUrl(exact).url).toHaveLength(2048);
    expect(rejection(() => normalizePictureUrl(exact + "a")).code).toBe("INVALID_PICTURE_URL");
  });

  it.each([
    ["nothing", undefined],
    ["a number", 42],
    ["an empty string", ""],
    ["only spaces", "   "],
    ["plain http", "http://images.example.com/a.png"],
    ["ftp", "ftp://images.example.com/a.png"],
    ["a script", "javascript:alert(1)"],
    ["inline data", "data:image/png;base64,AAAA"],
    ["a protocol-relative link", "//images.example.com/a.png"],
    ["a relative path", "/pictures/a.png"],
    ["text that is not a link", "not a link"],
    ["a space inside the link", "https://images.example.com/my map.png"],
    ["a user name", "https://user@images.example.com/a.png"],
    ["a user name and password", "https://user:secret@images.example.com/a.png"]
  ])("refuses %s", (_name, value) => {
    const error = rejection(() => normalizePictureUrl(value));

    expect(error).toBeInstanceOf(AppError);
    expect(error.statusCode).toBe(400);
    expect(error.code).toBe("INVALID_PICTURE_URL");
  });

  it.each([
    "https://localhost/a.png",
    "https://app.localhost/a.png",
    "https://127.0.0.1/a.png",
    "https://10.0.0.5/a.png",
    "https://192.168.1.20/a.png",
    "https://169.254.169.254/latest/meta-data",
    "https://8.8.8.8/a.png",
    "https://[::1]/a.png",
    "https://[2001:db8::1]/a.png",
    "https://2130706433/a.png",
    "https://0x7f.1/a.png",
    "https://intranet/a.png",
    "https://printer.local/a.png",
    "https://wiki.internal/a.png",
    "https://nas.lan/a.png",
    "https://router.home/a.png",
    "https://files.corp/a.png",
    "https://portal.intranet/a.png"
  ])("never points a viewer's browser at %s", (url) => {
    expect(rejection(() => normalizePictureUrl(url)).code).toBe("INVALID_PICTURE_URL");
  });
});

describe("picture titles", () => {
  it("is optional, trimmed, and limited to 80 characters", () => {
    expect(normalizePictureTitle(undefined)).toBe("");
    expect(normalizePictureTitle(null)).toBe("");
    expect(normalizePictureTitle("  Dock Ward  ")).toBe("Dock Ward");
    expect(normalizePictureTitle("a".repeat(80))).toHaveLength(80);

    const error = rejection(() => normalizePictureTitle("a".repeat(81)));

    expect(error.statusCode).toBe(400);
    expect(error.code).toBe("INVALID_PICTURE_TITLE");
  });

  it("refuses a title that is not text", () => {
    expect(rejection(() => normalizePictureTitle(7)).statusCode).toBe(400);
    expect(rejection(() => normalizePictureTitle({ text: "x" })).statusCode).toBe(400);
  });
});

describe("picture host", () => {
  it("names the site so the GM can see where viewers' browsers will connect", () => {
    expect(getPictureHost("https://Images.Example.com/a.png")).toBe("images.example.com");
    expect(getPictureHost("not a link")).toBe("");
  });
});

describe("live tracker events", () => {
  it("every kind of tracker change becomes the same hint on the campaign", () => {
    publishSessionChanged.mockClear();

    publishCampaignEvent({ type: "live-encounter.updated", campaignId: "camp1", revision: 4 });
    publishCampaignEvent({ type: "party-member.updated", campaignId: "camp2" });
    publishCampaignEvent({ type: "encounter-creature.updated", campaignId: "camp3" });

    expect(publishSessionChanged.mock.calls.map((call) => (call as unknown[])[0])).toEqual(["camp1", "camp2", "camp3"]);
  });
});
