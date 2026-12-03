import { describe, expect, it } from 'vitest';
import { CameraError } from '../features/camera/camera';
import { BrowserDeviceAdapter, detectBrowserCapabilities, type BrowserEnv } from './browser';
import { MockDeviceAdapter } from './mock';
import { DeviceUnavailableError } from './types';

function env(overrides: Partial<BrowserEnv> = {}, kinds: string[] = []): BrowserEnv {
  return {
    isSecureContext: true,
    navigator: {
      onLine: true,
      maxTouchPoints: 0,
      mediaDevices: {
        getUserMedia: () => undefined,
        enumerateDevices: () => Promise.resolve(kinds.map((kind) => ({ kind }))),
      },
    },
    hasAudioContext: true,
    hasSpeechSynthesis: true,
    hasSpeechRecognition: false,
    ...overrides,
  };
}

describe('browser capability detection', () => {
  it('reports plugged-in devices without asking for permission', async () => {
    const caps = await detectBrowserCapabilities(
      env({}, ['audioinput', 'videoinput', 'audiooutput']),
    );
    expect(caps).toMatchObject({ microphone: true, camera: true, speaker: true, gpio: false });
  });

  it('needs a secure context for microphone and camera', async () => {
    const caps = await detectBrowserCapabilities(
      env({ isSecureContext: false }, ['audioinput', 'videoinput']),
    );
    expect(caps).toMatchObject({ microphone: false, camera: false, secureContext: false });
  });

  it('survives browsers without mediaDevices or refusing enumeration', async () => {
    const none = await detectBrowserCapabilities(env({ navigator: { onLine: true } }));
    expect(none.microphone).toBe(false);
    const refusing = env();
    refusing.navigator.mediaDevices!.enumerateDevices = () => Promise.reject(new Error('no'));
    expect((await detectBrowserCapabilities(refusing)).camera).toBe(false);
  });

  it('never pretends listening or capture work without the hardware', async () => {
    const adapter = new BrowserDeviceAdapter(env());
    await expect(adapter.startListening()).rejects.toBeInstanceOf(DeviceUnavailableError);
    // No camera API in the test environment: a clear camera error, not a fake image.
    await expect(adapter.captureImage()).rejects.toBeInstanceOf(CameraError);
    expect((await adapter.getStatus()).battery).toEqual({ available: false });
  });
});

describe('mock device', () => {
  it('is deterministic and refuses what it does not have', async () => {
    const bare = new MockDeviceAdapter();
    await expect(bare.startListening()).rejects.toThrow('microphone');
    const full = new MockDeviceAdapter({ microphone: true, camera: true, speaker: true });
    await full.startListening();
    expect(full.listening).toBe(true);
    expect((await full.captureImage()).mimeType).toBe('image/jpeg');
    await full.playAudio({ kind: 'url', url: '/x.wav' });
    expect(full.played).toHaveLength(1);
  });
});
