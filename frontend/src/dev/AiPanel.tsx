import { useCallback, useEffect, useState, type ReactNode } from 'react';
import {
  aiApi,
  assistantApi,
  type AiStatus,
  type CompareProvider,
  type CompareRow,
  type DeviceInfo,
  type PrimaryProvider,
  type RouterCallView,
  type SimProvider,
  type Simulation,
} from '../features/assistant/api';
import { providerLabel } from '../features/assistant/CloudBadge';
import { useVoiceStatus } from '../features/voice/useVoice';

/**
 * AI routing in the development dashboard (docs/assistant.md §3, §9): which provider
 * answers and why, local models (Ollama), resources, latencies and a side-by-side
 * comparison with the same personality and prompts.
 */

const PRIMARIES: { value: PrimaryProvider; label: string }[] = [
  { value: 'groq', label: 'Groq (nuvem, principal)' },
  { value: 'gemini', label: 'Gemini (nuvem)' },
  { value: 'ollama', label: 'Ollama (local, opcional)' },
  { value: 'mock', label: 'Simulado (sem IA)' },
];

const FAILABLE: SimProvider[] = ['groq', 'groq_reasoning', 'gemini', 'ollama', 'mock'];
const COMPARABLE: CompareProvider[] = ['groq', 'groq_reasoning', 'gemini', 'ollama', 'mock'];

const PROMPTS = [
  'Oi, BMO! Tudo bem?',
  'BMO, que horas são?',
  'Põe um timer de 5 minutos.',
  'Me conta uma curiosidade sobre o mar.',
  'Explica por que o céu é azul.',
];

const KEEP_ALIVES = ['0', '30s', '60s', '5m', '30m'];

function deviceLabel(d: DeviceInfo): string {
  const what =
    d.kind === 'raspberry-pi' ? (d.model ?? 'Raspberry Pi') : 'computador de desenvolvimento';
  return `${what} · ${d.machine}${d.cpus ? `, ${d.cpus} CPUs` : ''}`;
}

type Act = (fn: () => Promise<unknown>) => Promise<void>;

const ms = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `${v} ms`);
const num = (v: number | null | undefined, unit = '') =>
  v === null || v === undefined ? '—' : `${v}${unit}`;

export function AiPanel({
  simulation,
  Section,
}: {
  simulation: Simulation | null;
  Section: (p: { title: string; open?: boolean; children: ReactNode }) => ReactNode;
}) {
  const [ai, setAi] = useState<AiStatus | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setAi(await aiApi.status());
    } catch (err) {
      setProblem(`Status da IA indisponível: ${String(err)}`);
    }
  }, []);
  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), 2000);
    return () => clearInterval(timer);
  }, [refresh]);

  const act: Act = async (fn) => {
    try {
      await fn();
      setProblem(null);
    } catch (err) {
      setProblem(String(err));
    }
    void refresh();
  };

  return (
    <>
      <Section title="Roteamento de IA">
        {problem && <pre className="dash-problem">{problem}</pre>}
        {ai ? <Routing ai={ai} simulation={simulation} act={act} /> : '…'}
      </Section>
      <Section title="Modelo local (Ollama)" open={false}>
        {ai ? <Ollama ai={ai} act={act} /> : '…'}
      </Section>
      <Section title="Recursos e latência" open={false}>
        {ai ? <Resources ai={ai} /> : '…'}
      </Section>
      <Section title="Comparar provedores" open={false}>
        <Compare act={act} />
      </Section>
    </>
  );
}

function Routing({
  ai,
  simulation,
  act,
}: {
  ai: AiStatus;
  simulation: Simulation | null;
  act: Act;
}) {
  const prefs = ai.routing.preferences;
  const plan = ai.routing.lastPlan;
  const failing = new Set(simulation?.failingProviders ?? []);
  const toggleFailing = (p: SimProvider, on: boolean) => {
    const next = new Set(failing);
    if (on) next.add(p);
    else next.delete(p);
    return assistantApi.simulate({ failingProviders: [...next] });
  };
  return (
    <>
      <dl className="kv">
        <dt>Medido em</dt>
        <dd>
          {deviceLabel(ai.resources.device)}
          {ai.resources.device.kind === 'raspberry-pi'
            ? ' (números do aparelho)'
            : ' (não representa o Raspberry Pi)'}
        </dd>
        <dt>Uso pago</dt>
        <dd>{ai.allowPaidUsage ? 'permitido (ALLOW_PAID_AI_USAGE)' : 'bloqueado'}</dd>
      </dl>
      <label className="toggle">
        Principal{' '}
        <select
          value={prefs.primary}
          onChange={(e) =>
            void act(() => aiApi.preferences({ primary: e.target.value as PrimaryProvider }))
          }
        >
          {PRIMARIES.map((p) => (
            <option key={p.value} value={p.value}>
              {p.label}
            </option>
          ))}
        </select>
      </label>
      <div className="muted">
        Reserva: {providerLabel(prefs.secondary)} · imagens: {providerLabel(prefs.vision)} ·
        raciocínio: {prefs.reasoning}
      </div>
      <label className="toggle">
        <input
          type="checkbox"
          checked={prefs.autoRouting}
          onChange={(e) => void act(() => aiApi.preferences({ autoRouting: e.target.checked }))}
        />
        Roteamento automático <span className="muted">— reserva, imagens e raciocínio</span>
      </label>
      <label className="toggle">
        <input
          type="checkbox"
          checked={prefs.localOnly}
          onChange={(e) => void act(() => aiApi.preferences({ localOnly: e.target.checked }))}
        />
        Só local <span className="muted">— nada de texto, áudio ou imagem vai para a nuvem</span>
      </label>
      <label className="toggle">
        <input
          type="checkbox"
          checked={prefs.localCommands}
          onChange={(e) => void act(() => aiApi.preferences({ localCommands: e.target.checked }))}
        />
        Comandos locais <span className="muted">— horas, timers, alarmes sem IA</span>
      </label>

      <table className="dash-table">
        <thead>
          <tr>
            <th>Provedor</th>
            <th>Modelo</th>
            <th>Pronto?</th>
            <th>Hoje</th>
          </tr>
        </thead>
        <tbody>
          {ai.routing.providers.map((p) => (
            <tr key={p.name}>
              <td>
                {p.name} <span className="muted">{p.cloud ? 'nuvem' : 'local'}</span>
              </td>
              <td>
                <code>{p.model ?? '—'}</code>
              </td>
              <td className={p.usable ? '' : 'bad'} title={p.lastError?.detail ?? p.note ?? ''}>
                {p.usable ? 'sim' : p.why}
                {p.cooldownS > 0 && ` (pausa ${p.cooldownS} s)`}
              </td>
              <td>
                {p.usage
                  ? `${p.usage.today.requests}${p.usage.dailyLimit ? `/${p.usage.dailyLimit}` : ''}`
                  : '—'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <WebSearchLine info={ai.webSearch} />

      {plan && (
        <div className="muted">
          Última decisão:{' '}
          {plan.candidates.map((c) => `${c.provider} (${c.reason})`).join(' → ') || 'nenhum'}
          {plan.skipped.length > 0 &&
            ` · pulados: ${plan.skipped.map((s) => `${s.provider} (${s.reason})`).join(', ')}`}
        </div>
      )}
      <Calls calls={ai.routing.calls} />

      {simulation && (
        <>
          <div className="muted">Simular falha (como “indisponível”):</div>
          <div className="row">
            {FAILABLE.map((p) => (
              <label key={p} className="toggle">
                <input
                  type="checkbox"
                  checked={failing.has(p)}
                  onChange={(e) => void act(() => toggleFailing(p, e.target.checked))}
                />
                {p}
              </label>
            ))}
          </div>
          <div className="muted">
            Sem internet e limite de requisições ficam em Simulação, mais abaixo.
          </div>
        </>
      )}
      <div className="row">
        <button onClick={() => void act(aiApi.cancel)}>Cancelar geração</button>
      </div>
    </>
  );
}

function Calls({ calls }: { calls: RouterCallView[] }) {
  if (calls.length === 0) return <div className="muted">Nenhuma chamada de modelo ainda.</div>;
  return (
    <table className="dash-table">
      <thead>
        <tr>
          <th>Provedor</th>
          <th>1º token</th>
          <th>Total</th>
          <th>tok/s</th>
          <th>Tokens</th>
        </tr>
      </thead>
      <tbody>
        {[...calls].reverse().map((c) => (
          <tr key={`${c.at}-${c.provider}`} title={c.reason}>
            <td className={c.ok ? '' : 'bad'}>
              {c.provider}
              {c.fallbackFrom && <span className="muted"> (após {c.fallbackFrom})</span>}
              {!c.ok && ` ✗ ${c.error ?? ''}`}
            </td>
            <td>{ms(c.ttftMs)}</td>
            <td>{ms(c.totalMs)}</td>
            <td>{num(c.tokensPerSecond)}</td>
            <td>
              {num(c.inputTokens)} → {num(c.outputTokens)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Ollama({ ai, act }: { ai: AiStatus; act: Act }) {
  const local = ai.local;
  const opts = local.options;
  const installed = local.installed ?? [];
  const loaded = local.loaded ?? [];
  const [canRun, whyNot] = ai.policy.canRunLocal;
  const set = (ollama: Parameters<typeof aiApi.preferences>[0]['ollama']) =>
    void act(() => aiApi.preferences({ ollama }));
  return (
    <>
      <label className="toggle">
        <input
          type="checkbox"
          checked={local.enabled}
          onChange={(e) => set({ enabled: e.target.checked })}
        />
        Usar Ollama <span className="muted">— opcional; nenhum modelo é baixado sozinho</span>
      </label>
      <dl className="kv">
        <dt>Servidor</dt>
        <dd>
          <code>{local.baseUrl}</code>{' '}
          {local.available ? `ok${local.version ? ` (v${local.version})` : ''}` : local.reason}
        </dd>
        <dt>Pode rodar agora?</dt>
        <dd className={canRun ? '' : 'bad'}>{canRun ? 'sim' : whyNot}</dd>
        <dt>Carregados</dt>
        <dd>
          {loaded.length === 0
            ? 'nenhum'
            : loaded
                .map((m) => `${m.name} (${m.sizeMb} MB, ctx ${m.contextLength ?? '?'})`)
                .join(', ')}
        </dd>
        <dt>Gerando</dt>
        <dd>
          {local.active.length} de no máximo {local.maxConcurrent}
        </dd>
      </dl>
      <label className="toggle">
        Modelo{' '}
        <select value={local.model} onChange={(e) => set({ model: e.target.value })}>
          {!installed.some((m) => m.name === local.model) && (
            <option value={local.model}>{local.model} (não baixado)</option>
          )}
          {installed.map((m) => (
            <option key={m.name} value={m.name}>
              {m.name} · {m.parameters ?? '?'} · {m.sizeMb} MB
            </option>
          ))}
        </select>
      </label>
      {installed.length === 0 && local.available && (
        <div className="muted">
          Baixe um modelo você mesmo, por exemplo <code>ollama pull {local.model}</code>.
        </div>
      )}
      <div className="row">
        <label className="toggle">
          Contexto{' '}
          <select
            value={opts.contextSize}
            onChange={(e) => set({ contextSize: Number(e.target.value) })}
          >
            {[1024, 2048, 4096, 8192].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <label className="toggle">
          Máx. tokens{' '}
          <select
            value={opts.maxTokens ?? ''}
            onChange={(e) => e.target.value && set({ maxTokens: Number(e.target.value) })}
          >
            {opts.maxTokens === null && <option value="">padrão do assistente</option>}
            {[64, 128, 256, 512].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <label className="toggle">
          Manter carregado{' '}
          <select value={opts.keepAlive} onChange={(e) => set({ keepAlive: e.target.value })}>
            {[...new Set([...KEEP_ALIVES, opts.keepAlive])].map((v) => (
              <option key={v} value={v}>
                {v === '0' ? 'descarregar já' : v}
              </option>
            ))}
          </select>
        </label>
        <label className="toggle">
          Threads{' '}
          <select
            value={opts.numThread}
            onChange={(e) => set({ numThread: Number(e.target.value) })}
          >
            {[0, 1, 2, 3, 4].map((n) => (
              <option key={n} value={n}>
                {n === 0 ? 'auto' : n}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="toggle">
        <input
          type="checkbox"
          checked={opts.tools}
          onChange={(e) => set({ tools: e.target.checked })}
        />
        Ferramentas no modelo local{' '}
        <span className="muted">— modelos pequenos erram; comandos locais são mais seguros</span>
      </label>
      <div className="row">
        <button disabled={!local.available || !canRun} onClick={() => void act(() => aiApi.load())}>
          Carregar
        </button>
        <button disabled={loaded.length === 0} onClick={() => void act(() => aiApi.unload())}>
          Descarregar
        </button>
        <button onClick={() => void act(aiApi.refreshOllama)}>Atualizar</button>
        <button disabled={local.active.length === 0} onClick={() => void act(aiApi.cancel)}>
          Cancelar geração
        </button>
      </div>
    </>
  );
}

function Resources({ ai }: { ai: AiStatus }) {
  const r = ai.resources;
  const voice = useVoiceStatus();
  const stt = ai.speech.stt;
  const lastStt = stt.calls[stt.calls.length - 1];
  const throttled = r.throttling && (r.throttling.throttledNow || r.throttling.underVoltageNow);
  return (
    <dl className="kv">
      <dt>Aparelho</dt>
      <dd>{deviceLabel(r.device)}</dd>
      <dt>Memória</dt>
      <dd>
        {num(r.memory.availableMb, ' MB')} livres de {num(r.memory.totalMb, ' MB')} · backend{' '}
        {num(r.memory.processMb, ' MB')}
      </dd>
      <dt>CPU</dt>
      <dd>
        {num(r.cpuPercent, '%')} · {num(r.temperatureC, ' °C')}
        {r.throttling && (throttled ? ' · limitando (throttling)' : ' · sem throttling')}
      </dd>
      <dt>Limites</dt>
      <dd>
        local só com ≥ {ai.policy.min_free_memory_mb} MB livres, ≤ {ai.policy.max_cpu_temp_c} °C, ≤{' '}
        {ai.policy.max_cpu_percent}% CPU
        {ai.policy.allow_during_game ? '' : ', fora do jogo'}
      </dd>
      <dt>Modo · jogo</dt>
      <dd>
        {r.appMode} · {r.gameFps === null ? 'sem jogo aberto' : `${r.gameFps} fps`}
      </dd>
      <dt>Gerações locais</dt>
      <dd>{r.activeInference}</dd>
      <dt>Transcrição</dt>
      <dd>
        {stt.providers.map((p) => `${p.name}${p.configured ? '' : ' (indisponível)'}`).join(' → ')}
        {lastStt && ` · última: ${lastStt.provider} ${ms(lastStt.ms)}${lastStt.ok ? '' : ' ✗'}`}
      </dd>
      <dt>Piper</dt>
      <dd>
        {ai.speech.piper.available
          ? `instalado · última síntese ${ms(ai.speech.piper.lastMs)}`
          : (ai.speech.piper.note ?? 'não instalado')}
      </dd>
      <dt>Nesta tela</dt>
      <dd>
        fala→texto {ms(voice.metrics.sttMs)} · voz começa {ms(voice.metrics.ttsMs)} · fim da fala →
        voz do BMO {ms(voice.metrics.e2eMs)}
      </dd>
    </dl>
  );
}

function Compare({ act }: { act: Act }) {
  const [prompt, setPrompt] = useState(PROMPTS[0] ?? '');
  const [chosen, setChosen] = useState<Set<CompareProvider>>(new Set(['groq', 'gemini']));
  const [withTools, setWithTools] = useState(false);
  const [rows, setRows] = useState<CompareRow[] | null>(null);
  const [device, setDevice] = useState<DeviceInfo | null>(null);
  const [busy, setBusy] = useState(false);

  const run = () =>
    act(async () => {
      setBusy(true);
      try {
        const res = await aiApi.compare(prompt.trim(), [...chosen], withTools);
        setRows(res.results);
        setDevice(res.device);
      } finally {
        setBusy(false);
      }
    });

  return (
    <>
      <div className="muted">
        Mesma personalidade e mesmas instruções para todos; não entra no histórico. Conta no limite
        diário de cada provedor.
      </div>
      <select value="" onChange={(e) => e.target.value && setPrompt(e.target.value)}>
        <option value="">Exemplos…</option>
        {PROMPTS.map((p) => (
          <option key={p} value={p}>
            {p}
          </option>
        ))}
      </select>
      <textarea
        value={prompt}
        maxLength={500}
        rows={2}
        aria-label="Pergunta para comparar"
        onChange={(e) => setPrompt(e.target.value)}
      />
      <div className="row">
        {COMPARABLE.map((p) => (
          <label key={p} className="toggle">
            <input
              type="checkbox"
              checked={chosen.has(p)}
              onChange={(e) => {
                const next = new Set(chosen);
                if (e.target.checked) next.add(p);
                else next.delete(p);
                setChosen(next);
              }}
            />
            {p}
          </label>
        ))}
      </div>
      <label className="toggle">
        <input
          type="checkbox"
          checked={withTools}
          onChange={(e) => setWithTools(e.target.checked)}
        />
        Com ferramentas{' '}
        <span className="muted">— só mostra o que o modelo pediu; nada é executado</span>
      </label>
      <button disabled={busy || !prompt.trim() || chosen.size === 0} onClick={() => void run()}>
        {busy ? 'Comparando…' : 'Comparar'}
      </button>
      {rows && (
        <>
          <div className="muted">Medido em: {device ? deviceLabel(device) : '—'}.</div>
          <ol className="tool-log">
            {rows.map((r) => (
              <li key={r.provider} className={r.ok ? 'tool tool-completed' : 'tool tool-failed'}>
                <div>
                  <b>{r.provider}</b> <code>{r.model ?? ''}</code>{' '}
                  <span className="muted">
                    1º token {ms(r.ttftMs)} · total {ms(r.totalMs)} · {num(r.tokensPerSecond)} tok/s
                    · {num(r.inputTokens)}→{num(r.outputTokens)} tokens
                    {r.localModelMemoryMb ? ` · modelo ${r.localModelMemoryMb} MB` : ''}
                  </span>
                </div>
                {r.ok ? (
                  <>
                    <div>{r.text || <em>(sem texto)</em>}</div>
                    {r.toolCalls && r.toolCalls.length > 0 && (
                      <pre>
                        ferramentas:{' '}
                        {r.toolCalls
                          .map((c) => `${c.name} ${JSON.stringify(c.arguments)}`)
                          .join('; ')}
                      </pre>
                    )}
                  </>
                ) : (
                  <pre>
                    {r.error}: {r.detail}
                  </pre>
                )}
              </li>
            ))}
          </ol>
        </>
      )}
    </>
  );
}

/** Web search (docs/assistant.md §3e): on or off, and how much of today's limit is used. */
function WebSearchLine({ info }: { info: AiStatus['webSearch'] }) {
  if (!info) return null;
  if (!info.configured) {
    return <div className="muted">Busca na internet: desligada (sem TAVILY_API_KEY)</div>;
  }
  const used = `${info.usedToday ?? 0}/${info.dailyLimit ?? '?'} hoje`;
  return (
    <div className="muted">
      Busca na internet ({info.provider ?? 'tavily'}): {used}
      {info.available ? '' : ' · indisponível agora (sem internet ou modo só local)'}
    </div>
  );
}
