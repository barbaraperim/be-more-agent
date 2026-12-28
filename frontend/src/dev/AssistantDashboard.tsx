import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { detectBrowserCapabilities, currentBrowserEnv } from '../device/browser';
import type { DeviceCapabilities } from '../device/types';
import { assistantApi, type AssistantStatus, type Simulation } from '../features/assistant/api';
import {
  assistantStates,
  expressions,
  type AssistantStateName,
  type ClientEvent,
} from '../protocol/events';
import { BY_EXPRESSION } from '../features/face/look';
import type { ConnectionStatus } from '../services/socket';
import type { BmoState } from '../state';
import { facePreview, useFacePreview } from './facePreview';
import { AiPanel } from './AiPanel';
import { CameraPanel } from './CameraPanel';
import { DiagnosticsPanel } from './DiagnosticsPanel';
import { MemoryPanel } from './LocalPanels';
import { MusicPanel } from './MusicPanel';
import { VoicePanel } from './VoicePanel';

interface Props {
  state: BmoState;
  status: ConnectionStatus;
  send: (event: ClientEvent) => boolean;
}

const STATE_LABELS: Record<AssistantStateName, string> = {
  idle: 'à vontade',
  sleeping: 'dormindo',
  listening: 'escutando',
  transcribing: 'transcrevendo',
  thinking: 'pensando',
  executing_tool: 'usando ferramenta',
  speaking: 'falando',
  interrupted: 'interrompido',
  offline: 'sem internet',
  error: 'erro',
};

const MODE_LABELS: Record<BmoState['mode'], string> = {
  companion: 'modo companhia',
  game: 'modo jogo',
  sleep: 'modo dormir',
  photos: 'galeria de fotos',
  music: 'modo música',
  video: 'modo vídeo',
  settings: 'configurações',
  shutdown: 'desligando',
};

type SimulationFlag = Exclude<keyof Simulation, 'failingProviders'>;

const SIMULATIONS: { key: SimulationFlag; label: string; effect: string }[] = [
  { key: 'internetLoss', label: 'Sem internet', effect: 'provedor falha como offline' },
  { key: 'rateLimit', label: 'Limite de requisições (429)', effect: 'o principal recusa' },
  { key: 'providerTimeout', label: 'Provedor lento (timeout)', effect: 'o principal não responde' },
  { key: 'toolFailure', label: 'Ferramentas falham', effect: 'toda ferramenta falha' },
  { key: 'lowBattery', label: 'Bateria fraca', effect: 'get_device_status' },
  { key: 'missingMicrophone', label: 'Sem microfone', effect: 'push-to-talk recusado' },
  { key: 'missingCamera', label: 'Sem câmera', effect: 'capacidades (marco 4)' },
  { key: 'gpioUnavailable', label: 'GPIO indisponível', effect: 'capacidades' },
];

/** Development dashboard (docs/assistant.md §9). Never part of the kiosk screen. */
export function AssistantDashboard({ state, status, send }: Props) {
  const [info, setInfo] = useState<AssistantStatus | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const assistant = state.assistant;

  const refresh = useCallback(async () => {
    try {
      setInfo(await assistantApi.status());
      setProblem(null);
    } catch (err) {
      setProblem(`Backend indisponível: ${String(err)}`);
    }
  }, []);

  // Refresh after every change of state and every few seconds.
  useEffect(() => {
    void refresh();
  }, [refresh, assistant.state, assistant.tools.length, assistant.lastError, status]);
  useEffect(() => {
    const timer = setInterval(() => void refresh(), 3000);
    return () => clearInterval(timer);
  }, [refresh]);

  const act = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      setProblem(null);
    } catch (err) {
      setProblem(String(err));
    }
    void refresh();
  };

  return (
    <aside className="dash" aria-label="Painel de desenvolvimento">
      <header className="dash-head">
        <strong>Painel do BMO</strong>
        <span className={`pill-state st-${assistant.state}`}>{STATE_LABELS[assistant.state]}</span>
        <span className="tag" title="Modo do aparelho">
          {MODE_LABELS[state.mode]}
        </span>
      </header>
      {problem && <pre className="dash-problem">{problem}</pre>}

      <Conversation state={state} send={send} act={act} />
      <VoicePanel open />
      <MemoryPanel state={state} enabled={info?.memoryEnabled ?? true} />
      <MusicPanel />
      <CameraPanel camera={info?.camera} capturing={state.capture !== null} />
      <Provider info={info} lastError={assistant.lastError} />
      <AiPanel simulation={info?.simulation ?? null} Section={Section} />
      <DiagnosticsPanel Section={Section} />
      <Tools info={info} state={state} />
      <Expressions />
      <Environment status={status} />
      {info?.simulation && <SimulationControls simulation={info.simulation} act={act} />}
      <Section title="Próximos marcos" open={false}>
        <ul className="dash-list">
          <li>Modelo próprio &quot;Hey Bimo&quot; e detecção de fim de fala: marco 5</li>
          <li>Testar no Raspberry Pi de verdade (GPIO, câmera, áudio USB, kiosk): marco 6</li>
          <li>Medições de IA local no Raspberry Pi (Ollama, whisper.cpp, Piper): marco 7</li>
        </ul>
      </Section>
    </aside>
  );
}

function Section({
  title,
  open = true,
  children,
}: {
  title: string;
  open?: boolean;
  children: ReactNode;
}) {
  return (
    <details className="dash-section" open={open}>
      <summary>{title}</summary>
      {children}
    </details>
  );
}

function Conversation({
  state,
  send,
  act,
}: Omit<Props, 'status'> & { act: (fn: () => Promise<unknown>) => Promise<void> }) {
  const [text, setText] = useState('');
  const listRef = useRef<HTMLOListElement>(null);
  const { transcript, requestId } = state.assistant;

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [transcript]);

  const submit = () => {
    const value = text.trim();
    if (!value) return;
    setText('');
    void act(() => assistantApi.send(value));
  };

  return (
    <Section title="Conversa">
      <ol className="transcript" ref={listRef}>
        {transcript.length === 0 && <li className="muted">Diga oi para o BMO.</li>}
        {transcript.map((e) => (
          <li key={`${e.requestId}-${e.role}`} className={`msg msg-${e.role} msg-${e.status}`}>
            <b>{e.role === 'user' ? 'Você' : 'BMO'}</b> {e.text || '…'}
            {e.fallback && <em> (fala de contingência)</em>}
            {e.status === 'cancelled' && <em> (interrompido)</em>}
          </li>
        ))}
      </ol>
      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <input
          value={text}
          maxLength={1000}
          placeholder="BMO, o que você está fazendo?"
          aria-label="Mensagem para o BMO"
          onChange={(e) => setText(e.target.value)}
          onFocus={() => send({ type: 'assistant_listening', active: true })}
          onBlur={() => send({ type: 'assistant_listening', active: false })}
        />
        <button type="submit" disabled={!text.trim()}>
          Enviar
        </button>
      </form>
      <div className="row">
        <button disabled={!requestId} onClick={() => void act(assistantApi.cancel)}>
          Cancelar resposta
        </button>
        <button onClick={() => void act(assistantApi.clear)}>Limpar conversa</button>
        <span className="muted">Focar o campo deixa o BMO escutando.</span>
      </div>
    </Section>
  );
}

function Provider({
  info,
  lastError,
}: {
  info: AssistantStatus | null;
  lastError: BmoState['assistant']['lastError'];
}) {
  if (!info) return <Section title="Provedor de IA">…</Section>;
  const { provider, usage } = info;
  const today = usage.today;
  return (
    <Section title="Provedor de IA">
      <dl className="kv">
        <dt>Provedor</dt>
        <dd>
          {provider.name} {provider.local ? '(local)' : '(nuvem)'}
          {!provider.configured && <span className="bad"> não configurado</span>}
        </dd>
        <dt>Modelo</dt>
        <dd>
          <code>{provider.model ?? '—'}</code>
        </dd>
        {provider.note && (
          <>
            <dt>Nota</dt>
            <dd>{provider.note}</dd>
          </>
        )}
        <dt>Hoje</dt>
        <dd>
          {today.requests} requisições
          {usage.dailyLimit !== null && ` de ${usage.dailyLimit} (limite local)`}
        </dd>
        <dt>Tokens hoje</dt>
        <dd>
          {today.inputTokens} entrada · {today.outputTokens} saída
        </dd>
        <dt>Latência</dt>
        <dd>
          última {usage.lastLatencyMs ?? '—'} ms · média {today.avgLatencyMs ?? '—'} ms
        </dd>
        <dt>Erros hoje</dt>
        <dd>
          {today.errors} ({today.rateLimits} por limite de taxa)
        </dd>
        <dt>Mês</dt>
        <dd>{usage.month.requests} requisições</dd>
      </dl>
      {lastError && (
        <div className="dash-error">
          <b>Último erro:</b> <code>{lastError.kind}</code>
          {lastError.detail && <pre>{lastError.detail}</pre>}
          <div className="muted">BMO disse: “{lastError.message}”</div>
        </div>
      )}
    </Section>
  );
}

function Tools({ info, state }: { info: AssistantStatus | null; state: BmoState }) {
  const calls = [...state.assistant.tools].reverse();
  return (
    <Section title="Ferramentas">
      <div className="muted">
        Disponíveis agora: {info ? info.tools.map((t) => t.name).join(', ') || 'nenhuma' : '…'}
      </div>
      <ol className="tool-log">
        {calls.length === 0 && <li className="muted">Nenhuma chamada ainda.</li>}
        {calls.map((t) => (
          <li key={`${t.requestId}-${t.callId}`} className={`tool tool-${t.status}`}>
            <div>
              <code>{t.name}</code> <span className="tag">{t.failure ?? t.status}</span>
              {t.durationMs !== undefined && <span className="muted"> {t.durationMs} ms</span>}
            </div>
            <pre>argumentos: {JSON.stringify(t.arguments)}</pre>
            {t.result && <pre>resultado: {JSON.stringify(t.result)}</pre>}
          </li>
        ))}
      </ol>
    </Section>
  );
}

function Expressions() {
  const preview = useFacePreview();
  const setExpression = (value: string) =>
    void fetch('/api/dev/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'expression', value }),
    });
  return (
    <Section title="Expressões" open={false}>
      <div className="row">
        {expressions.map((e) => (
          <button key={e} title={e} onClick={() => setExpression(e)}>
            {BY_EXPRESSION[e].label}
          </button>
        ))}
      </div>
      <div className="muted">Pré-visualizar um estado do assistente (só visual):</div>
      <div className="row">
        {assistantStates.map((s) => (
          <button
            key={s}
            aria-pressed={preview === s}
            onClick={() => facePreview.set(preview === s ? null : s)}
          >
            {STATE_LABELS[s]}
          </button>
        ))}
      </div>
    </Section>
  );
}

function Environment({ status }: { status: ConnectionStatus }) {
  const [browser, setBrowser] = useState<DeviceCapabilities | null>(null);
  const [backend, setBackend] = useState<Awaited<
    ReturnType<typeof assistantApi.capabilities>
  > | null>(null);
  useEffect(() => {
    void detectBrowserCapabilities(currentBrowserEnv()).then(setBrowser);
    assistantApi.capabilities().then(setBackend, () => setBackend(null));
  }, [status]);
  const yes = (v: boolean | undefined) => (v ? 'sim' : 'não');
  return (
    <Section title="Ambiente" open={false}>
      <dl className="kv">
        <dt>Modo</dt>
        <dd>Browser Mode (desenvolvimento){backend && ` · backend: ${backend.mode}`}</dd>
        <dt>Backend</dt>
        <dd>{status === 'open' ? 'conectado' : status}</dd>
        <dt>Contexto seguro</dt>
        <dd>{yes(browser?.secureContext)} (necessário para microfone e câmera)</dd>
        <dt>Microfone</dt>
        <dd>{yes(browser?.microphone)}</dd>
        <dt>Câmera</dt>
        <dd>{yes(browser?.camera)}</dd>
        <dt>Áudio</dt>
        <dd>{yes(browser?.speaker)}</dd>
        <dt>Voz do navegador</dt>
        <dd>
          síntese {yes(browser?.browserSpeechSynthesis)} · reconhecimento{' '}
          {yes(browser?.browserSpeechRecognition)} (pode usar servidores do navegador)
        </dd>
        <dt>GPIO</dt>
        <dd>{yes(backend?.gpio)}</dd>
        <dt>Internet (backend)</dt>
        <dd>{yes(backend?.internet)}</dd>
      </dl>
    </Section>
  );
}

function SimulationControls({
  simulation,
  act,
}: {
  simulation: Simulation;
  act: (fn: () => Promise<unknown>) => Promise<void>;
}) {
  return (
    <Section title="Simulação">
      {SIMULATIONS.map(({ key, label, effect }) => (
        <label key={key} className="toggle">
          <input
            type="checkbox"
            checked={simulation[key]}
            onChange={(e) => void act(() => assistantApi.simulate({ [key]: e.target.checked }))}
          />
          {label} <span className="muted">— {effect}</span>
        </label>
      ))}
    </Section>
  );
}
