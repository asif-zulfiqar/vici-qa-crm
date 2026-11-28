import { describe, expect, it } from "vitest";
import { audioLinkProblem, linkExpired, playbackProblem, RECORDING_UNAVAILABLE } from "../src/lib/audio";

describe("playbackProblem", () => {
  it("502 from the recording server, other 5xx and network problems: not available right now", () => {
    expect(playbackProblem(502)).toBe(RECORDING_UNAVAILABLE);
    expect(playbackProblem(500)).toBe(RECORDING_UNAVAILABLE);
    expect(playbackProblem("network")).toBe(RECORDING_UNAVAILABLE);
    expect(RECORDING_UNAVAILABLE).toBe("Recording not available right now.");
  });

  it("explains 403, 404 and a file the browser cannot play", () => {
    expect(playbackProblem(403)).toMatch(/expired/);
    expect(playbackProblem(404)).toMatch(/not on the recording server/);
    expect(playbackProblem(206)).toMatch(/cannot be played/);
  });
});

describe("audioLinkProblem", () => {
  it("maps the API's answers to the player's words", () => {
    expect(audioLinkProblem(502, "bad_gateway", "x")).toBe(RECORDING_UNAVAILABLE);
    expect(audioLinkProblem(403, "forbidden", "x")).toMatch(/permission/);
    expect(audioLinkProblem(404, "not_found", "no such call")).toBe("This call was not found.");
    expect(audioLinkProblem(0, "network", "The server cannot be reached.")).toBe("The server cannot be reached.");
  });
});

describe("linkExpired", () => {
  it("is true from 5 seconds before the expiry", () => {
    const expires = Date.parse("2026-11-25T15:05:00Z");
    expect(linkExpired(expires, expires - 10_000)).toBe(false);
    expect(linkExpired(expires, expires - 4_000)).toBe(true);
    expect(linkExpired(expires, expires + 1)).toBe(true);
  });
});
