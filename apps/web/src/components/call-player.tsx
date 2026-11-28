// A small recording player: play / pause, back and forward 10 s, and a position slider.
//
// How a recording plays (the browser never sees the recording server):
//   1. On "Play" we ask POST /api/calls/:id/audio-link for a short-lived link (5 minutes,
//      only for this user). The API writes an audit row for every link, so we ask only when
//      someone really wants to listen, never in advance.
//   2. The link ("/api/audio/<token>") goes into <audio src>. The API streams the file and
//      supports Range requests, so jumping forward works.
//   3. An <audio> element only says "error", never why. Then we ask the same link for one byte
//      to get the HTTP status: 403 = link expired -> get a new link once and carry on at the
//      same second; 502 = recording server failed -> "Recording not available right now".
import { useEffect, useRef, useState } from "react";
import { LoaderCircle, Pause, Play, RotateCcw, RotateCw } from "lucide-react";
import type { AudioLinkResponse } from "@vici/shared";
import { Button } from "@/components/ui/button";
import { ApiRequestError, api, errorMessage } from "@/lib/api";
import { audioLinkProblem, playbackProblem, RECORDING_UNAVAILABLE, type ProbeResult } from "@/lib/audio";
import { formatLength } from "@/lib/time";
import { cn } from "@/lib/utils";

type AudioLink = { url: string; expiresAtMs: number };

const SKIP_SECONDS = 10;
const AUDIO_PATH = "/api/audio/";

async function requestLink(recordingId: string): Promise<AudioLink> {
  const res = await api.post<AudioLinkResponse>(`/calls/${encodeURIComponent(recordingId)}/audio-link`);
  // Only ever play from our own API.
  if (typeof res.url !== "string" || !res.url.startsWith(AUDIO_PATH)) throw new Error("unexpected audio link");
  return { url: res.url, expiresAtMs: Date.parse(res.expiresAt) };
}

/** Asks the audio link for one byte, to learn the HTTP status behind a playback error. */
async function probeAudio(url: string): Promise<ProbeResult> {
  try {
    const res = await fetch(url, { headers: { Range: "bytes=0-0" }, cache: "no-store" });
    void res.body?.cancel().catch(() => undefined);
    return res.status;
  } catch {
    return "network";
  }
}

function linkProblem(error: unknown): string {
  if (error instanceof ApiRequestError) return audioLinkProblem(error.status, error.code, errorMessage(error));
  return RECORDING_UNAVAILABLE;
}

/** Only one recording plays at a time on the page. */
function pauseOtherAudio(self: HTMLAudioElement) {
  document.querySelectorAll("audio").forEach((audio) => {
    if (audio !== self && !audio.paused) audio.pause();
  });
}

type Phase = "idle" | "loading" | "ready" | "error";

export function CallPlayer({
  recordingId,
  durationSec,
  autoStart = false,
  className,
}: {
  recordingId: string;
  /** Recording length from the API, used until the browser knows the real length. */
  durationSec: number | null;
  /** Start at once (the user just pressed a play button in the list). */
  autoStart?: boolean;
  className?: string;
}) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [link, setLink] = useState<AudioLink | null>(null);
  const [phase, setPhase] = useState<Phase>(autoStart ? "loading" : "idle");
  const [message, setMessage] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const [current, setCurrent] = useState(0);
  const [mediaDuration, setMediaDuration] = useState<number | null>(null);

  // Plain values the media event handlers need; they do not change what is drawn.
  const wantPlay = useRef(false);
  const resumeAt = useRef<number | null>(null);
  const playingRef = useRef(false);
  const linkBusy = useRef(false);
  const refreshedAfterError = useRef(false);
  const autoStarted = useRef(false);

  async function loadLink(play: boolean, resumeTime: number | null) {
    if (linkBusy.current) return; // no second POST (and audit row) while one is running
    linkBusy.current = true;
    try {
      const next = await requestLink(recordingId);
      wantPlay.current = play;
      resumeAt.current = resumeTime;
      setLink(next);
      setPhase("ready");
      setMessage(null);
    } catch (error) {
      setPhase("error");
      setMessage(linkProblem(error));
    } finally {
      linkBusy.current = false;
    }
  }

  useEffect(() => {
    // The ref keeps React's development double-run from asking for two links.
    if (!autoStart || autoStarted.current) return;
    autoStarted.current = true;
    void loadLink(true, null);
    // Runs once for this player; a new recording gets a new player (key).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function onMediaError() {
    const audio = audioRef.current;
    if (!audio || !link) return;
    const time = audio.currentTime;
    const wasPlaying = playingRef.current || wantPlay.current;
    setPlaying(false);
    setBuffering(false);
    const result = await probeAudio(link.url);
    if (result === 403 && !refreshedAfterError.current) {
      // The 5-minute link ran out (e.g. jumping forward later): one new link, same second.
      refreshedAfterError.current = true;
      await loadLink(wasPlaying, time);
      return;
    }
    setPhase("error");
    setMessage(playbackProblem(result));
  }

  function togglePlay() {
    const audio = audioRef.current;
    if (phase === "idle" || phase === "error") {
      refreshedAfterError.current = false;
      setPhase("loading");
      setMessage(null);
      void loadLink(true, phase === "error" && audio ? audio.currentTime : null);
      return;
    }
    if (!audio || phase !== "ready") return;
    if (audio.paused) audio.play().catch(() => setPlaying(false));
    else audio.pause();
  }

  const duration = mediaDuration ?? durationSec ?? 0;
  const ready = phase === "ready";

  function seek(seconds: number) {
    const audio = audioRef.current;
    if (!audio || !ready) return;
    const max = duration > 0 ? duration : Number.POSITIVE_INFINITY;
    const target = Math.min(Math.max(0, seconds), max);
    audio.currentTime = target;
    setCurrent(target);
  }

  const busy = phase === "loading" || (ready && buffering);

  return (
    <div className={cn("grid gap-1.5", className)}>
      <div className="flex items-center gap-1.5 rounded-lg border bg-card px-2 py-1.5">
        <Button
          size="icon-sm"
          aria-label={playing ? "Pause" : "Play recording"}
          onClick={togglePlay}
          disabled={phase === "loading"}
        >
          {busy ? <LoaderCircle className="animate-spin" /> : playing ? <Pause /> : <Play />}
        </Button>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={`Back ${SKIP_SECONDS} seconds`}
          disabled={!ready}
          onClick={() => seek(current - SKIP_SECONDS)}
        >
          <RotateCcw />
        </Button>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={`Forward ${SKIP_SECONDS} seconds`}
          disabled={!ready}
          onClick={() => seek(current + SKIP_SECONDS)}
        >
          <RotateCw />
        </Button>
        <span className="w-11 text-right text-xs tabular-nums">{formatLength(current)}</span>
        <input
          type="range"
          aria-label="Position in the recording"
          className="h-1.5 min-w-16 flex-1 cursor-pointer accent-primary disabled:cursor-default disabled:opacity-50"
          min={0}
          max={duration > 0 ? duration : 0}
          step={1}
          value={Math.min(current, duration > 0 ? duration : 0)}
          disabled={!ready || duration <= 0}
          onChange={(e) => seek(Number(e.currentTarget.value))}
        />
        <span className="w-11 text-xs text-muted-foreground tabular-nums">{duration > 0 ? formatLength(duration) : "—"}</span>
      </div>
      {message && (
        <p role="alert" className="text-sm text-destructive">
          {message}
        </p>
      )}
      <audio
        ref={audioRef}
        src={link?.url}
        preload="metadata"
        onLoadedMetadata={(e) => {
          const audio = e.currentTarget;
          if (Number.isFinite(audio.duration) && audio.duration > 0) setMediaDuration(audio.duration);
          if (resumeAt.current !== null) {
            audio.currentTime = resumeAt.current;
            setCurrent(resumeAt.current);
            resumeAt.current = null;
          }
          if (wantPlay.current) {
            wantPlay.current = false;
            // A browser may block sound that does not follow a click: then the user presses Play.
            audio.play().catch(() => setPlaying(false));
          }
        }}
        onDurationChange={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setMediaDuration(d);
        }}
        onTimeUpdate={(e) => setCurrent(e.currentTarget.currentTime)}
        onPlay={(e) => {
          playingRef.current = true;
          setPlaying(true);
          pauseOtherAudio(e.currentTarget);
        }}
        onPause={() => {
          playingRef.current = false;
          setPlaying(false);
        }}
        onEnded={() => {
          playingRef.current = false;
          setPlaying(false);
        }}
        onWaiting={() => setBuffering(true)}
        onPlaying={() => {
          setBuffering(false);
          refreshedAfterError.current = false;
        }}
        onCanPlay={() => setBuffering(false)}
        onError={() => void onMediaError()}
      />
    </div>
  );
}
