import {
  DeviceUnavailableError,
  type AudioSource,
  type CapturedImage,
  type DeviceAdapter,
  type DeviceCapabilities,
  type DeviceStatus,
} from './types';

export const NO_CAPABILITIES: DeviceCapabilities = {
  microphone: false,
  speaker: false,
  camera: false,
  gpio: false,
  touchscreen: false,
  wakeWord: false,
  secureContext: true,
  browserSpeechRecognition: false,
  browserSpeechSynthesis: false,
};

/** Deterministic adapter for tests: whatever capabilities it is given, nothing real. */
export class MockDeviceAdapter implements DeviceAdapter {
  readonly kind = 'mock' as const;
  listening = false;
  played: AudioSource[] = [];

  constructor(
    private readonly capabilities: Partial<DeviceCapabilities> = {},
    private readonly status: DeviceStatus = { online: true, battery: { available: false } },
  ) {}

  private get caps(): DeviceCapabilities {
    return { ...NO_CAPABILITIES, ...this.capabilities };
  }

  getCapabilities(): Promise<DeviceCapabilities> {
    return Promise.resolve(this.caps);
  }

  getStatus(): Promise<DeviceStatus> {
    return Promise.resolve(this.status);
  }

  startListening(): Promise<void> {
    if (!this.caps.microphone) {
      return Promise.reject(new DeviceUnavailableError('microphone', 'not connected'));
    }
    this.listening = true;
    return Promise.resolve();
  }

  stopListening(): Promise<void> {
    this.listening = false;
    return Promise.resolve();
  }

  captureImage(): Promise<CapturedImage> {
    if (!this.caps.camera) {
      return Promise.reject(new DeviceUnavailableError('camera', 'not connected'));
    }
    const data = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: 'image/jpeg' });
    return Promise.resolve({ mimeType: 'image/jpeg', width: 1, height: 1, data });
  }

  playAudio(audio: AudioSource): Promise<void> {
    if (!this.caps.speaker) {
      return Promise.reject(new DeviceUnavailableError('speaker', 'not connected'));
    }
    this.played.push(audio);
    return Promise.resolve();
  }

  stopAudio(): Promise<void> {
    return Promise.resolve();
  }
}
