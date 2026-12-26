import { useEffect, useSyncExternalStore } from 'react';
import type { ClientEvent } from '../../protocol/events';
import { buttons } from '../../services/input';
import type { BmoState } from '../../state';
import { assistantApi } from '../assistant/api';
import { audioFocus } from '../audio/focus';
import {
  DEFAULT_SPEECH_CONFIG,
  VoiceController,
  type SpeechConfig,
  type VoiceStatus,
} from './controller';
import { voiceSettings } from './settings';

let config: SpeechConfig = DEFAULT_SPEECH_CONFIG;
/** Screens over the face that own the buttons (A is not push-to-talk there). */
const OVERLAY_MODES = new Set<string>(['photos', 'music', 'settings', 'shutdown']);
// Resting: the first button only wakes BMO (the backend does it), it never starts a recording.
const NO_PUSH_TO_TALK = new Set<string>([...OVERLAY_MODES, 'sleep']);
// The screen's socket and on-screen lines, kept current by useVoice.
const link: {
  send: (event: ClientEvent) => boolean;
  say: (line: string) => void;
} = { send: () => false, say: () => undefined };
let shared: VoiceController | null = null;

/**
 * The screen's single voice controller (the dashboard reads the same one). A module
 * singleton rather than component state: React may build components twice in development.
 */
export function voiceController(): VoiceController {
  shared ??= new VoiceController({
    focus: audioFocus,
    settings: voiceSettings.get,
    config: () => config,
    pushToTalk: (action) => link.send({ type: 'push_to_talk', action }),
    speechEvent: (requestId, status) => link.send({ type: 'speech', requestId, status }),
    sendText: (text) => assistantApi.send(text, 'voice'),
    sendAudio: (wav) => assistantApi.sendAudio(wav),
    say: (line) => link.say(line),
  });
  return shared;
}

const subscribe = (l: () => void) => voiceController().subscribe(l);
const snapshot = () => voiceController().get();

export function useVoiceStatus(): VoiceStatus {
  return useSyncExternalStore(subscribe, snapshot);
}

export function speechConfig(): SpeechConfig {
  return config;
}

/**
 * Wires the voice controller to the screen: A is push-to-talk with no game open, B cancels,
 * BMO's answers are spoken, and local problems become BMO lines on the screen.
 * `enabled` is false on a static host (no backend) or while disconnected.
 */
export function useVoice(
  state: BmoState,
  send: (event: ClientEvent) => boolean,
  say: (line: string) => void,
  enabled: boolean,
): VoiceStatus {
  useEffect(() => {
    link.send = send;
    link.say = say;
  }, [send, say]);
  const controller = voiceController();

  useEffect(() => () => controller.dispose(), [controller]);
  useEffect(() => voiceSettings.subscribe(() => controller.refresh()), [controller]);

  // How the backend wants the screen to listen and speak.
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    assistantApi.speechConfig().then(
      (c) => {
        if (!alive) return;
        config = c;
        controller.refresh();
      },
      () => undefined, // keep the defaults
    );
    return () => {
      alive = false;
    };
  }, [enabled, controller]);

  // Speak BMO's answer as it streams.
  const speech = state.assistant.speech;
  useEffect(() => {
    controller.speech(enabled ? speech : null);
  }, [controller, speech, enabled]);

  // Sometimes a "Hmmm..." while BMO thinks (on the face only; a game has its own sounds).
  const thinkingFor =
    enabled && state.gameId === null && state.assistant.state === 'thinking'
      ? state.assistant.requestId
      : null;
  useEffect(() => {
    controller.thinking(thinkingFor);
  }, [controller, thinkingFor]);

  // Push-to-talk on A (companion mode only: in a game, the gallery, the music mode, the
  // settings or a shutdown, A belongs to them; the music mode talks on the triangle).
  const overlay = OVERLAY_MODES.has(state.mode);
  const gameOpen = state.gameId !== null || NO_PUSH_TO_TALK.has(state.mode);
  useEffect(() => {
    if (!enabled || gameOpen) {
      controller.cancel();
      return;
    }
    return buttons.subscribe((button, action) => {
      if (button === 'a') {
        void (action === 'press' ? controller.press() : controller.release());
      } else if (button === 'b' && action === 'press') {
        // The backend sees B too and leaves listening; no need to send cancel twice.
        controller.cancel(false);
      }
    });
  }, [controller, enabled, gameOpen]);

  // "Hey BMO" only on the idle face: not in a game, not during a conversation (BMO's own
  // voice must not wake it). While BMO rests it wakes him, if the person turned it on (the
  // setting itself is never changed by resting; docs/rest-mode.md).
  const assistantState = state.assistant.state;
  // In the music mode "Hey BMO" still works (ask for another song without a button).
  const wakeAllowed =
    enabled &&
    state.gameId === null &&
    (!overlay || state.mode === 'music') &&
    (assistantState === 'idle' || assistantState === 'offline' || assistantState === 'sleeping');
  useEffect(() => {
    controller.wakeWord(wakeAllowed);
  }, [controller, wakeAllowed]);

  return useVoiceStatus();
}
