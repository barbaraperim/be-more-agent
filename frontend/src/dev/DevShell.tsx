import type { ReactNode } from 'react';
import type { ClientEvent, ButtonName } from '../protocol/events';
import { buttons } from '../services/input';
import type { ConnectionStatus } from '../services/socket';
import { useVoiceStatus } from '../features/voice/useVoice';
import type { BmoState } from '../state';
import { AssistantDashboard } from './AssistantDashboard';
import './dev.css';

interface DevShellProps {
  children: ReactNode;
  state: BmoState;
  status: ConnectionStatus;
  send: (event: ClientEvent) => boolean;
}

/**
 * Development only (never in production or with `?kiosk`): BMO's 800 × 480 screen as on
 * the device, its buttons, its indicators, and the dashboard next to it.
 */
export default function DevShell({ children, state, status, send }: DevShellProps) {
  return (
    <div className="devshell">
      <section className="device" aria-label="BMO (pré-visualização do aparelho)">
        <div className="device-screen">{children}</div>
        <Indicators state={state} status={status} />
        <VirtualButtons />
        <p className="device-help">
          Teclado: setas, Z = A, X = B, Enter = START, Q = SELECT · <code>?kiosk</code> mostra só a
          tela
        </p>
      </section>
      <AssistantDashboard state={state} status={status} send={send} />
    </div>
  );
}

function Indicators({ state, status }: { state: BmoState; status: ConnectionStatus }) {
  const offline = state.assistant.state === 'offline' || status !== 'open';
  const voice = useVoiceStatus();
  const micOn = voice.mic !== 'off';
  return (
    <div className="device-indicators" role="status">
      <span
        className={`ind ${micOn ? 'ind-rec' : 'ind-off'}`}
        title={micOn ? 'Microfone ligado' : 'Microfone desligado'}
      >
        ● microfone{micOn ? ' (ouvindo)' : ''}
      </span>
      {/* The camera arrives in milestone 4. */}
      <span className="ind ind-off" title="Câmera desligada">
        ● câmera
      </span>
      <span className={`ind ${offline ? 'ind-warn' : 'ind-on'}`}>
        ● {status !== 'open' ? 'sem backend' : offline ? 'sem internet' : 'conectado'}
      </span>
    </div>
  );
}

const DPAD: [ButtonName, string][] = [
  ['up', '▲'],
  ['left', '◀'],
  ['right', '▶'],
  ['down', '▼'],
];

/** The same semantic button events as the physical buttons (and the keyboard). */
function VirtualButtons() {
  const bind = (button: ButtonName) => ({
    tabIndex: -1, // keep keyboard focus away: Space/Enter must not "click" these
    onPointerDown: (e: React.PointerEvent) => {
      e.preventDefault();
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      buttons.emit(button, 'press', 'virtual');
    },
    onPointerUp: () => buttons.emit(button, 'release', 'virtual'),
    onPointerCancel: () => buttons.emit(button, 'release', 'virtual'),
  });
  return (
    <div className="vbuttons">
      <div className="dpad">
        {DPAD.map(([b, label]) => (
          <button key={b} className={`vb dpad-${b}`} aria-label={b} {...bind(b)}>
            {label}
          </button>
        ))}
      </div>
      <div className="meta">
        <button className="vb pill" {...bind('select')}>
          SELECT
        </button>
        <button className="vb pill" {...bind('start')}>
          START
        </button>
      </div>
      <div className="ab">
        <button className="vb round b" {...bind('b')}>
          B
        </button>
        <button className="vb round a" {...bind('a')}>
          A
        </button>
      </div>
    </div>
  );
}
