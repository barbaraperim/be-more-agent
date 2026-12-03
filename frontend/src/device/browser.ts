import { captureOnce, type MediaEnv } from '../features/camera/camera';
import {
  DeviceUnavailableError,
  type AudioSource,
  type CapturedImage,
  type DeviceAdapter,
  type DeviceCapabilities,
  type DeviceStatus,
} from './types';

/** The pieces of the browser this adapter reads (injectable for tests). */
export interface BrowserEnv {
  isSecureContext: boolean;
  navigator: {
    onLine: boolean;
    maxTouchPoints?: number;
    mediaDevices?: {
      getUserMedia?: unknown;
      enumerateDevices?: () => Promise<{ kind: string }[]>;
    };
  };
  hasAudioContext: boolean;
  hasSpeechSynthesis: boolean;
  hasSpeechRecognition: boolean;
}

export function currentBrowserEnv(): BrowserEnv {
  const w = window as unknown as Record<string, unknown>;
  return {
    isSecureContext: window.isSecureContext,
    navigator,
    hasAudioContext: typeof AudioContext !== 'undefined',
    hasSpeechSynthesis: 'speechSynthesis' in window,
    hasSpeechRecognition: 'SpeechRecognition' in w || 'webkitSpeechRecognition' in w,
  };
}

/**
 * Capabilities from the real browser APIs, without asking for any permission:
 * `enumerateDevices` tells whether a microphone/camera is plugged in; access itself is
 * requested only when the user starts using it (milestones 2 and 4).
 */
export async function detectBrowserCapabilities(env: BrowserEnv): Promise<DeviceCapabilities> {
  const media = env.navigator.mediaDevices;
  const canCapture = env.isSecureContext && typeof media?.getUserMedia === 'function';
  let kinds = new Set<string>();
  if (canCapture && media?.enumerateDevices) {
    try {
      kinds = new Set((await media.enumerateDevices()).map((d) => d.kind));
    } catch {
      // Some browsers refuse before any permission was granted: assume unknown = absent.
    }
  }
  return {
    microphone: canCapture && kinds.has('audioinput'),
    camera: canCapture && kinds.has('videoinput'),
    speaker: env.hasAudioContext,
    gpio: false,
    touchscreen: (env.navigator.maxTouchPoints ?? 0) > 0,
    wakeWord: false,
    secureContext: env.isSecureContext,
    browserSpeechRecognition: env.hasSpeechRecognition,
    browserSpeechSynthesis: env.hasSpeechSynthesis,
  };
}

export class BrowserDeviceAdapter implements DeviceAdapter {
  readonly kind = 'browser' as const;

  constructor(private readonly env: BrowserEnv = currentBrowserEnv()) {}

  getCapabilities(): Promise<DeviceCapabilities> {
    return detectBrowserCapabilities(this.env);
  }

  getStatus(): Promise<DeviceStatus> {
    // Browsers expose no reliable battery for this purpose: reported as unavailable.
    return Promise.resolve({ online: this.env.navigator.onLine, battery: { available: false } });
  }

  startListening(): Promise<void> {
    return Promise.reject(new DeviceUnavailableError('microphone', 'milestone 2'));
  }

  stopListening(): Promise<void> {
    return Promise.resolve();
  }

  /** One frame from the webcam, resized to fit `maxSize`; the camera closes right after. */
  captureImage(maxSize = 768): Promise<CapturedImage> {
    const env = this.env;
    return captureOnce(maxSize, {
      isSecureContext: env.isSecureContext,
      mediaDevices: env.navigator.mediaDevices as MediaEnv['mediaDevices'],
    });
  }

  playAudio(audio: AudioSource): Promise<void> {
    void audio; // playback arrives with milestone 2
    return Promise.reject(new DeviceUnavailableError('speaker', 'milestone 2'));
  }

  stopAudio(): Promise<void> {
    return Promise.resolve();
  }
}
