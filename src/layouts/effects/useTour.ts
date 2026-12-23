import { useCallback, useEffect, useMemo, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

import type { WallRest } from './Wall';

export type Stop<T> = T & { y: number; height: number };

/** How long each one plays, and the pause between two. */
const PLAY_MS = 2200;
const PAUSE_MS = 500;
/** The first one waits longer: its shaders may have to be compiled, and the next scroll shouldn't meet that. */
const FIRST_MS = 1200;

/** "Remove animations" in the phone's settings. */
function useCalm(): boolean {
  const [calm, setCalm] = useState(true);
  useEffect(() => {
    let here = true;
    AccessibilityInfo.isReduceMotionEnabled().then(
      (on) => here && setCalm(on),
      () => here && setCalm(false),
    );
    const watch = AccessibilityInfo.addEventListener('reduceMotionChanged', setCalm);
    return () => {
      here = false;
      watch.remove();
    };
  }, []);
  return calm;
}

/**
 * Which moving tile plays right now: `held` if there is one, else those that are
 * fully on screen take turns, the one nearest the middle first. None while the
 * list moves or the phone is set to calm, and no turns while `on` is false.
 */
export function useTour<T>(stops: readonly Stop<T>[], on: boolean, covered = 0, held: Stop<T> | null = null): { current: Stop<T> | null; offset: number; onRest: (at: WallRest | null) => void } {
  const calm = useCalm();
  const [rest, setRest] = useState<WallRest | null>(null);
  const [turn, setTurn] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [started, setStarted] = useState(false);

  const visible = useMemo(() => {
    if (!rest || !on || held || calm) return [];
    const { offset } = rest;
    const viewport = rest.viewport - covered;
    const away = (s: Stop<T>) => Math.abs(s.y + s.height / 2 - offset - viewport / 2);
    return stops.filter((s) => s.y >= offset && s.y + s.height <= offset + viewport).sort((a, b) => away(a) - away(b));
  }, [stops, rest, on, covered, held, calm]);

  useEffect(() => {
    setTurn(0);
    setPlaying(false);
    setStarted(false);
  }, [visible]);
  useEffect(() => {
    if (visible.length === 0) return;
    const timer = setTimeout(
      () => {
        if (playing) setTurn((n) => (n + 1) % visible.length);
        setPlaying(!playing);
        setStarted(true);
      },
      playing ? PLAY_MS : started ? PAUSE_MS : FIRST_MS,
    );
    return () => clearTimeout(timer);
  }, [playing, started, visible]);

  const onRest = useCallback((at: WallRest | null) => setRest(at), []);
  const onScreen = held && !calm && rest && held.y + held.height > rest.offset && held.y < rest.offset + rest.viewport - covered;
  return { current: onScreen ? held : playing ? (visible[turn] ?? null) : null, offset: rest?.offset ?? 0, onRest };
}
