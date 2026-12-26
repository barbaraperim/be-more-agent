/**
 * Wi-Fi as BMO's settings show it (docs/network.md). Talks to `/api/network` (BMO's own
 * screen only). A password goes in one request body and is never kept anywhere here.
 */
import { screenCall } from '../../services/screenApi';

export type NetworkPhase =
  | 'disconnected'
  | 'scanning'
  | 'connecting'
  | 'connected'
  | 'auth_failed'
  | 'unavailable'
  | 'no_internet'
  | 'manager_unavailable'
  | 'unknown';

export type NetworkFailure =
  | 'auth_failed'
  | 'unavailable'
  | 'manager_unavailable'
  | 'invalid'
  | 'timeout'
  | 'failed'
  | 'busy'
  | 'scan_unavailable';

export interface WifiNetwork {
  ssid: string;
  signal: number;
  secure: boolean;
  saved: boolean;
  active: boolean;
}

export interface NetworkStatus {
  available: boolean;
  connected: boolean;
  ssid: string | null;
  signal: number | null;
  internet: 'full' | 'limited' | 'portal' | 'none' | 'unknown';
  adapter: string;
  phase: NetworkPhase;
  /** NetworkManager did not answer this time: this is the last known state. */
  stale?: boolean;
  lastError: NetworkPhase | null;
  simulated: boolean;
}

export type NetworkResult =
  ({ ok: true } & NetworkStatus) | { ok: false; error: NetworkFailure | string };

export const networkApi = {
  status: () => screenCall<NetworkStatus>('/api/network/status'),
  scan: () =>
    screenCall<{ networks: WifiNetwork[]; error?: string; busy?: boolean }>(
      '/api/network/scan',
      {},
    ),
  connect: (ssid: string, password: string | null, hidden = false) =>
    screenCall<NetworkResult>('/api/network/connect', { ssid, password, hidden }),
  disconnect: () => screenCall<NetworkResult>('/api/network/disconnect', {}),
  forget: (ssid: string) => screenCall<NetworkResult>('/api/network/forget', { ssid }),
};

/** 0-4 bars, like a phone. */
export function signalBars(signal: number | null | undefined): number {
  if (signal == null || signal <= 0) return 0;
  if (signal >= 75) return 4;
  if (signal >= 50) return 3;
  if (signal >= 25) return 2;
  return 1;
}

export function bars(signal: number | null | undefined): string {
  const n = signalBars(signal);
  return '▮'.repeat(n) + '▯'.repeat(4 - n);
}

/** What BMO says about the Wi-Fi (shown on the screen). */
export const PHASE_LINES: Record<NetworkPhase, string> = {
  connected: 'BMO está conectado e enxergando a internet.',
  no_internet: 'BMO está no Wi-Fi, mas a internet não responde.',
  disconnected: 'BMO não está em nenhuma rede.',
  scanning: 'BMO está procurando redes…',
  connecting: 'BMO está tentando entrar na rede…',
  auth_failed: 'A senha não abriu a porta. Vamos tentar de novo?',
  unavailable: 'BMO não alcança essa rede daqui.',
  manager_unavailable: 'BMO não consegue mexer no Wi-Fi deste aparelho.',
  unknown: 'BMO ainda não sabe como está o Wi-Fi. Já já ele olha de novo.',
};

export const FAILURE_LINES: Record<string, string> = {
  auth_failed: 'A senha não abriu a porta. Vamos tentar de novo?',
  unavailable: 'BMO não alcança essa rede daqui.',
  manager_unavailable: 'BMO não consegue mexer no Wi-Fi deste aparelho.',
  invalid: 'Essa senha não parece de Wi-Fi: precisa ter de 8 a 63 letras.',
  timeout: 'A rede demorou demais para responder.',
  busy: 'BMO ainda está ocupado com a rede. Espere um pouquinho.',
  scan_unavailable: 'BMO não conseguiu procurar redes agora. Tente de novo daqui a pouco.',
  failed: 'BMO não conseguiu entrar na rede.',
};

export function failureLine(error: string): string {
  return FAILURE_LINES[error] ?? FAILURE_LINES.failed ?? '';
}

/** The status could not be fetched: keep what was known, marked as old. */
export function staleStatus(previous: NetworkStatus | null): NetworkStatus | null {
  return previous ? { ...previous, stale: true } : null;
}
