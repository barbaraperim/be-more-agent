/**
 * BMO's settings, driven only by the physical buttons (docs/network.md, docs/power.md).
 * Pure: a view plus a button gives the next view and, maybe, an effect for the component
 * to run. Up/down choose, A confirms, B goes back (from the menu: back to BMO's face).
 */
import type { ButtonName } from '../../protocol/events';
import { keyboardButton, newKeyboard, type KeyboardState } from './keyboard';
import type { NetworkStatus, WifiNetwork } from './network';

export const SSID_MAX = 32;
export const PASSWORD_MAX = 64;

export type MenuItem = 'wifi' | 'volume' | 'hey' | 'data' | 'rest' | 'update' | 'power' | 'back';
export const MENU: { id: MenuItem; label: string }[] = [
  { id: 'wifi', label: 'Wi-Fi' },
  { id: 'volume', label: 'Volume' },
  { id: 'hey', label: 'Hey BMO' },
  { id: 'data', label: 'Meus dados' },
  { id: 'rest', label: 'Descanso' },
  { id: 'update', label: 'Atualizar BMO' },
  { id: 'power', label: 'Energia' },
  { id: 'back', label: 'Voltar' },
];

/** The menu with this item selected (coming back from its screen). */
export function menuAt(item: MenuItem): View {
  return { screen: 'menu', index: MENU.findIndex((m) => m.id === item) };
}

export type NetworkAction = 'connect' | 'disconnect' | 'forget' | 'back';
export type KeyboardPurpose = 'password' | 'hidden_ssid' | 'hidden_password';

export type View =
  | { screen: 'menu'; index: number }
  | { screen: 'wifi'; index: number }
  | { screen: 'network'; ssid: string; index: number }
  | {
      screen: 'keyboard';
      purpose: KeyboardPurpose;
      ssid: string;
      keyboard: KeyboardState;
    }
  | { screen: 'power' }
  | { screen: 'data' }
  | { screen: 'rest'; index: number }
  | { screen: 'hey'; index: number }
  // `auto`: BMO opened it himself to offer a new version (B / "Depois" goes back to his face).
  | { screen: 'update'; index: number; auto: boolean }
  | { screen: 'volume' };

export type Effect =
  | { kind: 'leave' }
  | { kind: 'scan' }
  | { kind: 'connect'; ssid: string; password: string | null; hidden: boolean }
  | { kind: 'disconnect' }
  | { kind: 'forget'; ssid: string };

export interface Step {
  view: View;
  effect?: Effect;
}

export interface WifiData {
  status: NetworkStatus | null;
  networks: WifiNetwork[];
  busy: boolean;
}

/** The rows of the Wi-Fi screen: the networks, then two actions. */
export type WifiRow =
  { kind: 'network'; network: WifiNetwork } | { kind: 'refresh' } | { kind: 'hidden' };

export function wifiRows(data: WifiData): WifiRow[] {
  return [
    ...data.networks.map((network) => ({ kind: 'network', network }) as WifiRow),
    { kind: 'refresh' },
    { kind: 'hidden' },
  ];
}

export function networkActions(network: WifiNetwork | undefined): NetworkAction[] {
  if (!network) return ['back'];
  if (network.active) return ['disconnect', 'forget', 'back'];
  if (network.saved) return ['connect', 'forget', 'back'];
  return ['connect', 'back'];
}

export const ACTION_LABELS: Record<NetworkAction, string> = {
  connect: 'Conectar',
  disconnect: 'Desconectar',
  forget: 'Esquecer esta rede',
  back: 'Voltar',
};

function wrap(index: number, length: number): number {
  return length <= 0 ? 0 : (index + length) % length;
}

function updown(button: ButtonName, index: number, length: number): number | null {
  if (button === 'up') return wrap(index - 1, length);
  if (button === 'down') return wrap(index + 1, length);
  return null;
}

export function settingsButton(view: View, button: ButtonName, data: WifiData): Step {
  switch (view.screen) {
    case 'menu': {
      const moved = updown(button, view.index, MENU.length);
      if (moved !== null) return { view: { ...view, index: moved } };
      if (button === 'b') return { view, effect: { kind: 'leave' } };
      if (button !== 'a') return { view };
      const item = MENU[view.index]?.id;
      if (item === 'wifi') return { view: { screen: 'wifi', index: 0 }, effect: { kind: 'scan' } };
      if (item === 'power') return { view: { screen: 'power' } };
      if (item === 'data') return { view: { screen: 'data' } };
      if (item === 'rest') return { view: { screen: 'rest', index: 0 } };
      if (item === 'hey') return { view: { screen: 'hey', index: 0 } };
      if (item === 'volume') return { view: { screen: 'volume' } };
      if (item === 'update') return { view: { screen: 'update', index: 0, auto: false } };
      return { view, effect: { kind: 'leave' } };
    }
    case 'wifi': {
      const rows = wifiRows(data);
      const moved = updown(button, view.index, rows.length);
      if (moved !== null) return { view: { ...view, index: moved } };
      if (button === 'b') return { view: menuAt('wifi') };
      if (button !== 'a' || data.busy) return { view };
      const row = rows[Math.min(view.index, rows.length - 1)];
      if (!row || row.kind === 'refresh') return { view, effect: { kind: 'scan' } };
      if (row.kind === 'hidden')
        return {
          view: { screen: 'keyboard', purpose: 'hidden_ssid', ssid: '', keyboard: newKeyboard() },
        };
      return { view: { screen: 'network', ssid: row.network.ssid, index: 0 } };
    }
    case 'network': {
      const network = data.networks.find((n) => n.ssid === view.ssid);
      const actions = networkActions(network);
      const moved = updown(button, view.index, actions.length);
      if (moved !== null) return { view: { ...view, index: moved } };
      const back: View = { screen: 'wifi', index: indexOf(data, view.ssid) };
      if (button === 'b') return { view: back };
      if (button !== 'a' || data.busy) return { view };
      const action = actions[Math.min(view.index, actions.length - 1)];
      if (!network || action === 'back' || action === undefined) return { view: back };
      if (action === 'disconnect') return { view: back, effect: { kind: 'disconnect' } };
      if (action === 'forget')
        return { view: back, effect: { kind: 'forget', ssid: network.ssid } };
      // Connect: an open or saved network needs no password (NetworkManager has it).
      if (!network.secure || network.saved)
        return {
          view: back,
          effect: { kind: 'connect', ssid: network.ssid, password: null, hidden: false },
        };
      return {
        view: {
          screen: 'keyboard',
          purpose: 'password',
          ssid: network.ssid,
          keyboard: newKeyboard(),
        },
      };
    }
    case 'keyboard': {
      const secret = view.purpose !== 'hidden_ssid';
      const result = keyboardButton(view.keyboard, button, {
        secret,
        maxLength: secret ? PASSWORD_MAX : SSID_MAX,
      });
      if (!result.done) return { view: { ...view, keyboard: result.state } };
      const back: View = { screen: 'wifi', index: indexOf(data, view.ssid) };
      if (result.done === 'cancel') return { view: back };
      const text = result.state.text;
      if (view.purpose === 'hidden_ssid') {
        if (!text.trim()) return { view: { ...view, keyboard: result.state } };
        return {
          view: {
            screen: 'keyboard',
            purpose: 'hidden_password',
            ssid: text,
            keyboard: newKeyboard(),
          },
        };
      }
      // An empty password on a hidden network means an open one.
      return {
        view: back,
        effect: {
          kind: 'connect',
          ssid: view.ssid,
          password: text === '' ? null : text,
          hidden: view.purpose === 'hidden_password',
        },
      };
    }
    case 'power':
    case 'data':
    case 'rest':
    case 'hey':
    case 'volume':
    case 'update':
      // These screens handle their own buttons (power.ts, data.ts...) and come back here.
      return button === 'b' ? { view: menuAt(view.screen) } : { view };
  }
}

function indexOf(data: WifiData, ssid: string): number {
  const i = data.networks.findIndex((n) => n.ssid === ssid);
  return i < 0 ? 0 : i;
}
