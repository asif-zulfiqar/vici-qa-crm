// What to tell the user when a recording cannot be played. Pure, tested.
//
// An <audio> element only says "error", never the HTTP status. So after an error the player
// asks the same URL for one byte (see probeAudio in the player) and gets the status here.

export const RECORDING_UNAVAILABLE = "Recording not available right now.";

/** "network" = the request did not reach the API. */
export type ProbeResult = number | "network";

/** True when the link has expired (or is about to): ask for a new one before playing. */
export function linkExpired(expiresAtMs: number, nowMs: number, marginMs = 5_000): boolean {
  return nowMs >= expiresAtMs - marginMs;
}

/** The player's message for a failed playback, by the probe's result. */
export function playbackProblem(result: ProbeResult): string {
  if (result === 403) return "The audio link has expired or you may no longer play recordings. Open the call again.";
  if (result === 404) return "This recording is not on the recording server.";
  if (result === 200 || result === 206) return "This recording cannot be played in this browser.";
  // 502 bad_gateway (recording server failed), other 5xx, network problems.
  return RECORDING_UNAVAILABLE;
}

/** The message when asking for an audio link fails (POST .../audio-link). */
export function audioLinkProblem(status: number, code: string, apiMessage: string): string {
  if (code === "bad_gateway" || status === 502) return RECORDING_UNAVAILABLE;
  if (status === 403) return "You do not have permission to play recordings.";
  if (status === 404) return "This call was not found.";
  return apiMessage;
}
