/**
 * REST calls to the local backend (docs/assistant.md). Answers stream over the WebSocket;
 * these only start, cancel and inspect. Same origin: Vite proxies /api in development.
 */

import type { SpeechConfig } from '../voice/controller';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  const wav = body instanceof Blob;
  const res = await fetch(url, {
    method,
    headers:
      body === undefined ? undefined : { 'Content-Type': wav ? 'audio/wav' : 'application/json' },
    body: body === undefined ? undefined : wav ? body : JSON.stringify(body),
  });
  if (!res.ok) throw new ApiError(res.status, `${res.status} ${await res.text()}`);
  return (await res.json()) as T;
}

export interface UsageView {
  requests: number;
  inputTokens: number;
  outputTokens: number;
  imageRequests: number;
  errors: number;
  rateLimits: number;
  avgLatencyMs: number | null;
}

export interface AssistantStatus {
  state: string;
  requestId: string | null;
  policy: { microphone: string; cancellable: boolean; accepts_input: boolean };
  provider: {
    name: string;
    model: string | null;
    configured: boolean;
    streaming: boolean;
    tools: boolean;
    images: boolean;
    local: boolean;
    note: string | null;
  };
  usage: {
    today: UsageView;
    month: UsageView;
    dailyLimit: number | null;
    remainingToday: number | null;
    lastLatencyMs: number | null;
    lastError: { kind: string; detail: string } | null;
  };
  tools: {
    name: string;
    description: string;
    sideEffect: string;
    permission: string;
    parameters: Record<string, unknown>;
  }[];
  history: { user: string; assistant: string }[];
  speech: SpeechConfig;
  mode: string;
  memoryEnabled: boolean;
  /** `available`: enabled and a screen is connected (BMO may ask it for a photo). */
  camera: { enabled: boolean; available: boolean; maxSize: number; countdownMs: number };
  simulation: Simulation | null;
}

export interface Simulation {
  internetLoss: boolean;
  rateLimit: boolean;
  providerTimeout: boolean;
  toolFailure: boolean;
  lowBattery: boolean;
  missingMicrophone: boolean;
  missingCamera: boolean;
  gpioUnavailable: boolean;
}

export interface BackendCapabilities {
  mode: 'browser' | 'device';
  gpio: boolean;
  internet: boolean;
  microphone: boolean;
  camera: boolean;
  speaker: boolean;
  wakeWord: boolean;
}

export interface AlarmView {
  id: string;
  kind: 'alarm' | 'timer';
  label: string;
  status: 'scheduled' | 'ringing' | 'done' | 'cancelled' | 'missed';
  fireAt: string;
  time: string;
  date: string;
  day: string;
  durationSeconds: number | null;
  secondsLeft: number;
  endReason: string | null;
}

export const memoryCategories = [
  'nome',
  'preferencia',
  'musica',
  'jogos',
  'lembrete',
  'aparelho',
  'outro',
] as const;
export type MemoryCategory = (typeof memoryCategories)[number];

export interface MemoryView {
  id: string;
  content: string;
  category: MemoryCategory;
  createdAt: string;
  updatedAt: string;
  source: 'conversation' | 'dashboard';
  userApproved: boolean;
}

export const localApi = {
  alarms: () => request<{ active: AlarmView[]; recent: AlarmView[] }>('GET', '/api/alarms'),
  createTimer: (durationSeconds: number, label = '') =>
    request<AlarmView>('POST', '/api/alarms', { kind: 'timer', durationSeconds, label }),
  createAlarm: (time: string, label = '') =>
    request<AlarmView>('POST', '/api/alarms', { kind: 'alarm', time, label }),
  cancelAlarm: (id: string) => request<AlarmView>('DELETE', `/api/alarms/${id}`),
  stopRinging: () => request<{ stopped: number }>('POST', '/api/alarms/stop'),
  memories: (q?: string) =>
    request<{ memories: MemoryView[]; total: number }>(
      'GET',
      q ? `/api/memory?q=${encodeURIComponent(q)}` : '/api/memory',
    ),
  addMemory: (content: string, category: MemoryCategory) =>
    request<MemoryView>('POST', '/api/memory', { content, category }),
  editMemory: (id: string, patch: { content?: string; category?: MemoryCategory }) =>
    request<MemoryView>('PATCH', `/api/memory/${id}`, patch),
  deleteMemory: (id: string) => request<{ deleted: boolean }>('DELETE', `/api/memory/${id}`),
  clearMemory: () => request<{ deleted: number }>('DELETE', '/api/memory'),
};

export const assistantApi = {
  status: () => request<AssistantStatus>('GET', '/api/assistant/status'),
  send: (text: string, source: 'text' | 'voice' = 'text') =>
    request<{ requestId: string }>('POST', '/api/assistant/message', { text, source }),
  /** A push-to-talk recording (16 kHz mono WAV): transcribed and answered by the backend. */
  sendAudio: (wav: Blob) => request<{ requestId: string }>('POST', '/api/assistant/audio', wav),
  /** Transcription only (dashboard microphone test). */
  transcribe: (wav: Blob) =>
    request<{ text: string; provider: string }>('POST', '/api/speech/transcribe', wav),
  speechConfig: () => request<SpeechConfig>('GET', '/api/speech/config'),
  cancel: () => request<{ cancelled: boolean }>('POST', '/api/assistant/cancel'),
  clear: () => request<{ cleared: boolean }>('POST', '/api/assistant/conversation/clear'),
  capabilities: () => request<BackendCapabilities>('GET', '/api/device/capabilities'),
  simulate: (patch: Partial<Simulation>) =>
    request<Simulation>('PATCH', '/api/dev/assistant/simulation', patch),
};
