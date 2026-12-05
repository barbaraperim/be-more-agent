import { useEffect } from 'react';
import type { RingingAlarm } from '../../state';
import { audioFocus } from '../audio/focus';

/**
 * A ringing alarm or timer (scheduled by the backend, docs/assistant.md §4d). Over BMO's face it
 * fills the screen; over a game it is a small banner, and the game keeps running underneath.
 * Any button on the face, or a tap here, stops it (the backend owns the alarm).
 */
export function AlarmOverlay({
  ringing,
  gameOpen,
  onStop,
}: {
  ringing: RingingAlarm[];
  gameOpen: boolean;
  onStop: () => void;
}) {
  useAlarmSound(ringing.length > 0);
  const alarm = ringing.at(-1);
  if (!alarm) return null;
  const title = alarmTitle(alarm);
  if (gameOpen) {
    return (
      <button type="button" className="alarm-banner" onPointerDown={onStop} role="alert">
        ⏰ {title} · toque para parar
      </button>
    );
  }
  return (
    <div className="alarm" role="alertdialog" aria-label={title} onPointerDown={onStop}>
      <div className="alarm-time">{alarm.time}</div>
      <div className="alarm-title">{title}</div>
      <div className="alarm-hint">Aperte qualquer botão ou toque para parar</div>
    </div>
  );
}

export function alarmTitle(alarm: RingingAlarm): string {
  const base = alarm.kind === 'timer' ? 'O timer acabou!' : 'Alarme!';
  return alarm.label ? `${base} ${alarm.label}` : base;
}

/**
 * A simple repeating beep (Web Audio, no file to load). Takes audio focus as `alarm`, which
 * stops BMO's voice; released when the alarm stops.
 */
function useAlarmSound(active: boolean): void {
  useEffect(() => {
    if (!active || typeof AudioContext === 'undefined') return;
    let ctx: AudioContext | null = null;
    let timer: ReturnType<typeof setInterval> | undefined;
    const focus = audioFocus.request('alarm', () => undefined);
    try {
      ctx = new AudioContext();
      void ctx.resume().catch(() => undefined);
      const beep = () => {
        if (!ctx) return;
        for (const offset of [0, 0.25, 0.5]) {
          const t = ctx.currentTime + offset;
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'square';
          osc.frequency.value = 880;
          gain.gain.setValueAtTime(0.0001, t);
          gain.gain.exponentialRampToValueAtTime(0.15, t + 0.02);
          gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
          osc.connect(gain).connect(ctx.destination);
          osc.start(t);
          osc.stop(t + 0.2);
        }
      };
      beep();
      timer = setInterval(beep, 1500);
    } catch {
      // No audio here: the overlay is still visible.
    }
    return () => {
      clearInterval(timer);
      void ctx?.close().catch(() => undefined);
      focus.release();
    };
  }, [active]);
}
