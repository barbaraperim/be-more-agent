import type { ReactNode } from 'react';
import type { ClientEvent } from '../protocol/events';
import { buttons, TRIANGLE_HOLD_MS, type PhysicalButton } from '../services/input';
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
          Teclado: setas, Z ou espaço = vermelho (A), X = verde (B), Enter = triângulo (toque: menu
          do BMO; segure {(TRIANGLE_HOLD_MS / 1000).toLocaleString('pt-BR')} s: pausa) ·{' '}
          <code>?kiosk</code> mostra só a tela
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

const DPAD: [PhysicalButton, string][] = [
  ['up', '▲'],
  ['left', '◀'],
  ['right', '▶'],
  ['down', '▼'],
];

/**
 * BMO's physical buttons as on the printed body: the yellow D-pad, the blue triangle, the
 * green circle and the big red button. They go through the same translation as the
 * keyboard and the GPIO buttons (services/input.ts).
 */
function VirtualButtons() {
  const bind = (button: PhysicalButton) => ({
    tabIndex: -1, // keep keyboard focus away: Space/Enter must not "click" these
    onPointerDown: (e: React.PointerEvent) => {
      e.preventDefault();
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      buttons.physical(button, 'press', 'virtual');
    },
    onPointerUp: () => buttons.physical(button, 'release', 'virtual'),
    onPointerCancel: () => buttons.physical(button, 'release', 'virtual'),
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
      <div className="face-buttons">
        <button
          className="vb triangle"
          aria-label="Triângulo azul: toque abre o menu do BMO, segure para pausar"
          title="Toque: menu do BMO (SELECT) · Segure: pausa (START)"
          {...bind('triangle')}
        />
        <button
          className="vb round green"
          aria-label="Botão verde (B): voltar"
          title="Verde (B): voltar / cancelar"
          {...bind('green')}
        />
        <button
          className="vb round red"
          aria-label="Botão vermelho (A): confirmar, segure para falar"
          title="Vermelho (A): confirmar · segure no rosto para falar com o BMO"
          {...bind('red')}
        />
      </div>
    </div>
  );
}
