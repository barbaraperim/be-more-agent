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
  /** Providers that fail as "unavailable" (fallback testing). */
  failingProviders: SimProvider[];
}

export type SimProvider = 'groq' | 'groq_reasoning' | 'gemini' | 'ollama' | 'mock';
export type PrimaryProvider = 'groq' | 'gemini' | 'ollama' | 'mock';
export type CompareProvider = SimProvider | 'commands';

export interface RouterProviderView {
  name: string;
  model: string | null;
  configured: boolean;
  cloud: boolean;
  local: boolean;
  tools: boolean;
  images: boolean;
  note: string | null;
  usable: boolean;
  why: string;
  cooldownS: number;
  lastError: { kind: string; detail: string } | null;
  usage: AssistantStatus['usage'] | null;
}

export interface RouterCallView {
  requestId: string | null;
  provider: string;
  model: string | null;
  reason: string;
  cloud: boolean;
  ok: boolean;
  error: string | null;
  ttftMs: number | null;
  totalMs: number;
  inputTokens: number | null;
  outputTokens: number | null;
  tokensPerSecond: number | null;
  toolCalls?: string[];
  fallbackFrom?: string | null;
  at: number;
}

export interface LocalModelInfo {
  name: string;
  sizeMb: number;
  parameters?: string | null;
  quantization?: string | null;
  vramMb?: number;
  expiresAt?: string | null;
  contextLength?: number | null;
}

export interface OllamaOptions {
  contextSize: number;
  keepAlive: string;
  /** null: the assistant's own output limit (BMO_AI_MAX_OUTPUT_TOKENS). */
  maxTokens: number | null;
  numThread: number;
  tools: boolean;
}

export interface DeviceInfo {
  kind: 'raspberry-pi' | 'computer';
  model: string | null;
  machine: string;
  system: string;
  cpus: number | null;
}

export interface AiStatus {
  routing: {
    preferences: {
      primary: string;
      secondary: string;
      vision: string;
      reasoning: string;
      autoRouting: boolean;
      localOnly: boolean;
      localCommands: boolean;
    };
    offline: boolean;
    providers: RouterProviderView[];
    lastPlan: {
      requestId: string | null;
      candidates: { provider: string; reason: string }[];
      skipped: { provider: string; reason: string }[];
    } | null;
    calls: RouterCallView[];
  };
  local: {
    checked?: boolean;
    available?: boolean;
    reason?: string;
    detail?: string;
    version?: string | null;
    installed?: LocalModelInfo[];
    loaded?: LocalModelInfo[];
    enabled: boolean;
    baseUrl: string;
    model: string;
    options: OllamaOptions;
    active: { model: string; startedAt?: number }[];
    maxConcurrent: number;
  };
  resources: {
    memory: { totalMb: number | null; availableMb: number | null; processMb: number | null };
    cpuPercent: number | null;
    temperatureC: number | null;
    throttling: {
      raw: string;
      throttledNow: boolean;
      underVoltageNow: boolean;
      softTempLimitNow: boolean;
    } | null;
    activeInference: number;
    appMode: string;
    gameFps: number | null;
    device: DeviceInfo;
  };
  policy: {
    min_free_memory_mb: number;
    max_cpu_temp_c: number;
    max_cpu_percent: number;
    allow_during_game: boolean;
    canRunLocal: [boolean, string];
  };
  speech: {
    stt: {
      providers: {
        name: string;
        cloud: boolean;
        configured: boolean;
        local: boolean;
        note: string | null;
      }[];
      calls: { provider: string; ok: boolean; ms?: number; error?: string | null }[];
    };
    piper: { available: boolean; note: string | null; lastMs: number | null };
  };
  allowPaidUsage: boolean;
  /** The web_search tool (Tavily): configured, offered now, searches today. */
  webSearch?: {
    configured: boolean;
    available: boolean;
    provider?: string;
    usedToday?: number;
    dailyLimit?: number;
  };
}

export interface CompareRow {
  provider: string;
  ok: boolean;
  text?: string;
  toolCalls?: { name: string; arguments: Record<string, unknown> }[];
  model?: string | null;
  inputTokens?: number | null;
  outputTokens?: number | null;
  tokensPerSecond?: number | null;
  error?: string;
  detail?: string;
  ttftMs: number | null;
  totalMs: number;
  backendMemoryDeltaMb: number | null;
  localModelMemoryMb?: number | null;
}

export interface PreferencesPatch {
  primary?: PrimaryProvider;
  autoRouting?: boolean;
  localOnly?: boolean;
  localCommands?: boolean;
  ollama?: Partial<Omit<OllamaOptions, 'maxTokens'>> & {
    enabled?: boolean;
    model?: string;
    maxTokens?: number;
  };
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

/** Development only: AI routing, local models and the provider comparison. */
export const aiApi = {
  status: () => request<AiStatus>('GET', '/api/dev/ai/status'),
  preferences: (patch: PreferencesPatch) =>
    request<AiStatus>('PATCH', '/api/dev/ai/preferences', patch),
  refreshOllama: () => request<AiStatus['local']>('POST', '/api/dev/ai/ollama/refresh'),
  load: (model?: string) => request<unknown>('POST', '/api/dev/ai/ollama/load', { model }),
  unload: (model?: string) => request<unknown>('POST', '/api/dev/ai/ollama/unload', { model }),
  cancel: () =>
    request<{ assistantCancelled: boolean; localGenerationsCancelled: number }>(
      'POST',
      '/api/dev/ai/cancel',
    ),
  compare: (prompt: string, providers: CompareProvider[], withTools: boolean) =>
    request<{ results: CompareRow[]; device: DeviceInfo }>('POST', '/api/dev/ai/compare', {
      prompt,
      providers,
      withTools,
    }),
};

export interface SpotifyStatus {
  configured: boolean;
  connected: boolean;
  deviceName: string;
  redirectUri: string;
  /** Phone login (QR code) is set up: SPOTIFY_RELAY_URI. */
  pairing: boolean;
}

/** Spotify connection (docs/spotify.md). Tokens stay on the backend. */
export const spotifyApi = {
  status: () => request<SpotifyStatus>('GET', '/api/spotify/status'),
  /** Opened in a new tab: Spotify's login page, then back to the backend's callback. */
  loginUrl: '/api/spotify/login',
  /** Show the QR code on BMO's screen (login from a phone on the same Wi-Fi). */
  startPairing: () =>
    request<{ active: boolean; url?: string; expiresInS?: number }>('POST', '/api/spotify/pair'),
  cancelPairing: async () => {
    const res = await fetch('/api/spotify/pair/cancel', { method: 'POST' });
    if (!res.ok) throw new ApiError(res.status, `${res.status} ${await res.text()}`);
  },
  disconnect: async () => {
    const res = await fetch('/api/spotify/disconnect', { method: 'POST' });
    if (!res.ok) throw new ApiError(res.status, `${res.status} ${await res.text()}`);
  },
};
