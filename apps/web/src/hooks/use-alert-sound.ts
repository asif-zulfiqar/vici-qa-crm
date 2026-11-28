// A short beep for new live floor alerts, made with the Web Audio API (no sound file).
// Browsers keep sound blocked until the user clicks or presses a key on the page: turning the
// toggle on is such a click, and when it was already on from an earlier visit we wait for the
// first click or key press anywhere to unlock it. The choice is kept in localStorage.
import { useCallback, useEffect, useRef, useState } from "react";
import { browserStorage, readSoundOn, writeSoundOn } from "@/lib/alerts";

type AudioContextClass = typeof AudioContext;

function audioContextClass(): AudioContextClass | null {
  if (typeof window === "undefined") return null;
  const w = window as Window & { webkitAudioContext?: AudioContextClass };
  return window.AudioContext ?? w.webkitAudioContext ?? null;
}

export function useAlertSound() {
  const [soundOn, setSoundOn] = useState(() => readSoundOn(browserStorage()));
  // Sound that was on from an earlier visit stays blocked until the first click or key press.
  const [blocked, setBlocked] = useState(() => readSoundOn(browserStorage()));
  const context = useRef<AudioContext | null>(null);
  const supported = audioContextClass() !== null;

  /** Creates or resumes the audio context; only works inside a click or key press. */
  const unlock = useCallback(() => {
    const Ctx = audioContextClass();
    if (!Ctx) return;
    try {
      context.current ??= new Ctx();
      void context.current
        .resume()
        .then(() => setBlocked(context.current?.state !== "running"))
        .catch(() => setBlocked(true));
    } catch {
      setBlocked(true);
    }
  }, []);

  // On from an earlier visit: unlock with the first click or key press on the page.
  useEffect(() => {
    if (!soundOn || context.current?.state === "running") return;
    const onGesture = () => unlock();
    window.addEventListener("pointerdown", onGesture, { once: true });
    window.addEventListener("keydown", onGesture, { once: true });
    return () => {
      window.removeEventListener("pointerdown", onGesture);
      window.removeEventListener("keydown", onGesture);
    };
  }, [soundOn, unlock]);

  // Free the audio device when the page closes.
  useEffect(
    () => () => {
      void context.current?.close().catch(() => undefined);
      context.current = null;
    },
    [],
  );

  const setOn = useCallback(
    (on: boolean) => {
      setSoundOn(on);
      writeSoundOn(browserStorage(), on);
      if (on) unlock();
    },
    [unlock],
  );

  /** Two short tones. Does nothing while sound is off or still blocked. */
  const beep = useCallback(() => {
    const ctx = context.current;
    if (!soundOn || !ctx || ctx.state !== "running") return;
    try {
      const now = ctx.currentTime;
      [880, 660].forEach((frequency, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const start = now + i * 0.18;
        osc.type = "sine";
        osc.frequency.value = frequency;
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.exponentialRampToValueAtTime(0.2, start + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.15);
        osc.connect(gain).connect(ctx.destination);
        osc.start(start);
        osc.stop(start + 0.16);
      });
    } catch {
      // No sound this time; the banner still shows the alert.
    }
  }, [soundOn]);

  return { supported, soundOn, blocked: soundOn && blocked, setSoundOn: setOn, beep };
}
