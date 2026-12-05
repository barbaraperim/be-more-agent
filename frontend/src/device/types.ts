/**
 * Hardware abstraction, screen side (docs/assistant.md). The rest of the app asks a
 * `DeviceAdapter` what the device can do; it never checks the user agent.
 *
 * - `BrowserDeviceAdapter`: a development computer (real browser microphone, webcam, audio).
 * - `MockDeviceAdapter`: deterministic, for tests (no microphone, camera or network).
 * - Raspberry Pi: GPIO, Picamera2 and USB audio are managed by the backend and reach the
 *   screen as events; the screen never touches GPIO.
 *
 * Capture is implemented (milestone 4: one webcam frame). Listening and playback on the
 * adapter still reject with `DeviceUnavailableError` (the voice feature uses its own
 * recorder and speech queue) instead of pretending to work.
 */

export interface DeviceCapabilities {
  microphone: boolean;
  speaker: boolean;
  camera: boolean;
  gpio: boolean;
  touchscreen: boolean;
  wakeWord: boolean;
  /** getUserMedia needs a secure context (localhost or HTTPS). */
  secureContext: boolean;
  /** Development conveniences; browser recognition may use the vendor's servers. */
  browserSpeechRecognition: boolean;
  browserSpeechSynthesis: boolean;
}

export interface DeviceStatus {
  online: boolean;
  /** Only when the hardware really reports it. */
  battery: { available: false } | { available: true; percent: number; charging: boolean };
}

export interface CapturedImage {
  mimeType: string;
  width: number;
  height: number;
  data: Blob;
}

export type AudioSource = { kind: 'url'; url: string } | { kind: 'blob'; blob: Blob };

export interface DeviceAdapter {
  readonly kind: 'browser' | 'mock' | 'raspberry-pi';
  getCapabilities(): Promise<DeviceCapabilities>;
  getStatus(): Promise<DeviceStatus>;
  startListening(): Promise<void>;
  stopListening(): Promise<void>;
  /** One frame (never a stream), at most `maxSize` px on its longest side. */
  captureImage(maxSize?: number): Promise<CapturedImage>;
  playAudio(audio: AudioSource): Promise<void>;
  stopAudio(): Promise<void>;
}

export class DeviceUnavailableError extends Error {
  constructor(
    readonly capability: keyof DeviceCapabilities,
    reason: string,
  ) {
    super(`${capability}: ${reason}`);
    this.name = 'DeviceUnavailableError';
  }
}
