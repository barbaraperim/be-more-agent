import { useCallback, useEffect, useState, type ReactNode } from 'react';
import {
  localApi,
  memoryCategories,
  type AlarmView,
  type MemoryCategory,
  type MemoryView,
} from '../features/assistant/api';
import type { BmoState } from '../state';

/** Dashboard sections for milestone 3: alarms and timers, and the memory inspector. */

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="dash-section" open>
      <summary>{title}</summary>
      {children}
    </details>
  );
}

function useAct(refresh: () => Promise<void>) {
  const [problem, setProblem] = useState<string | null>(null);
  const act = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      setProblem(null);
    } catch (err) {
      setProblem(String(err));
    }
    await refresh();
  };
  return { problem, act };
}

function formatLeft(s: number): string {
  if (s >= 3600) return `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`;
  if (s >= 60) return `${Math.floor(s / 60)} min ${s % 60} s`;
  return `${s} s`;
}

const END_LABELS: Record<string, string> = {
  stopped: 'parado',
  timeout: 'parou sozinho',
  cancelled: 'cancelado',
  missed: 'perdido (aparelho desligado)',
};

export function AlarmsPanel({ state }: { state: BmoState }) {
  const [data, setData] = useState<{ active: AlarmView[]; recent: AlarmView[] } | null>(null);
  const [time, setTime] = useState('07:30');
  const refresh = useCallback(async () => {
    try {
      setData(await localApi.alarms());
    } catch {
      setData(null);
    }
  }, []);
  const { problem, act } = useAct(refresh);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), 1000);
    return () => clearInterval(timer);
  }, [refresh, state.ringing.length]);

  return (
    <Section title="Alarmes e timers">
      <div className="row">
        <button onClick={() => void act(() => localApi.createTimer(10, 'teste'))}>
          Timer de 10 s
        </button>
        <button onClick={() => void act(() => localApi.createTimer(300))}>5 min</button>
        <input
          type="time"
          value={time}
          aria-label="Horário do alarme"
          onChange={(e) => setTime(e.target.value)}
        />
        <button disabled={!time} onClick={() => void act(() => localApi.createAlarm(time))}>
          Alarme
        </button>
        <button
          disabled={state.ringing.length === 0}
          onClick={() => void act(localApi.stopRinging)}
        >
          Parar o que toca
        </button>
      </div>
      {problem && <div className="bad">{problem}</div>}
      <ol className="tool-log">
        {!data?.active.length && <li className="muted">Nada agendado.</li>}
        {data?.active.map((a) => (
          <li key={a.id}>
            <code>{a.kind === 'timer' ? 'timer' : 'alarme'}</code> {a.day} às {a.time}
            {a.label && ` · ${a.label}`}{' '}
            <span className={a.status === 'ringing' ? 'bad' : 'muted'}>
              {a.status === 'ringing' ? 'tocando!' : `em ${formatLeft(a.secondsLeft)}`}
            </span>{' '}
            <button onClick={() => void act(() => localApi.cancelAlarm(a.id))}>Cancelar</button>
          </li>
        ))}
      </ol>
      {!!data?.recent.length && (
        <div className="muted">
          Recentes:{' '}
          {data.recent
            .slice(0, 5)
            .map(
              (a) =>
                `${a.kind === 'timer' ? 'timer' : 'alarme'} ${a.time} (${END_LABELS[a.endReason ?? ''] ?? a.status})`,
            )
            .join(' · ')}
        </div>
      )}
    </Section>
  );
}

export function MemoryPanel({ state, enabled }: { state: BmoState; enabled: boolean }) {
  const [items, setItems] = useState<MemoryView[]>([]);
  const [query, setQuery] = useState('');
  const [content, setContent] = useState('');
  const [category, setCategory] = useState<MemoryCategory>('preferencia');
  const [editing, setEditing] = useState<{ id: string; content: string } | null>(null);
  const refresh = useCallback(async () => {
    try {
      setItems((await localApi.memories(query.trim() || undefined)).memories);
    } catch {
      setItems([]);
    }
  }, [query]);
  const { problem, act } = useAct(refresh);

  useEffect(() => {
    if (enabled) void refresh();
  }, [refresh, enabled, state.memoryRev]);

  if (!enabled) {
    return (
      <Section title="Memória">
        <div className="muted">Desligada (BMO_ASSISTANT_MEMORY_ENABLED=false).</div>
      </Section>
    );
  }

  return (
    <Section title="Memória">
      <div className="muted">
        Só o que a pessoa pediu para o BMO lembrar. Fica em <code>data/assistant/assistant.db</code>
        ; trechos relacionados vão junto com a pergunta para o provedor de IA.
      </div>
      <input
        value={query}
        placeholder="Buscar…"
        aria-label="Buscar na memória"
        onChange={(e) => setQuery(e.target.value)}
      />
      <ol className="tool-log">
        {items.length === 0 && <li className="muted">Nenhuma lembrança.</li>}
        {items.map((m) => (
          <li key={m.id}>
            {editing?.id === m.id ? (
              <form
                className="composer"
                onSubmit={(e) => {
                  e.preventDefault();
                  void act(() => localApi.editMemory(m.id, { content: editing.content })).then(() =>
                    setEditing(null),
                  );
                }}
              >
                <input
                  value={editing.content}
                  maxLength={300}
                  aria-label="Editar lembrança"
                  onChange={(e) => setEditing({ id: m.id, content: e.target.value })}
                />
                <button type="submit">Salvar</button>
              </form>
            ) : (
              <>
                {m.content} <span className="tag">{m.category}</span>
                <span className="muted">
                  {' '}
                  {m.source === 'dashboard' ? 'painel' : 'conversa'}
                </span>{' '}
                <button onClick={() => setEditing({ id: m.id, content: m.content })}>Editar</button>
                <button onClick={() => void act(() => localApi.deleteMemory(m.id))}>Apagar</button>
              </>
            )}
          </li>
        ))}
      </ol>
      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault();
          const value = content.trim();
          if (!value) return;
          setContent('');
          void act(() => localApi.addMemory(value, category));
        }}
      >
        <input
          value={content}
          maxLength={300}
          placeholder="Gosta de jazz"
          aria-label="Nova lembrança de teste"
          onChange={(e) => setContent(e.target.value)}
        />
        <select
          value={category}
          aria-label="Categoria"
          onChange={(e) => setCategory(e.target.value as MemoryCategory)}
        >
          {memoryCategories.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        <button type="submit" disabled={!content.trim()}>
          Adicionar
        </button>
      </form>
      <div className="row">
        <button
          onClick={() => {
            if (window.confirm('Apagar todas as lembranças do BMO?')) {
              void act(localApi.clearMemory);
            }
          }}
        >
          Apagar tudo
        </button>
      </div>
      {problem && <div className="bad">{problem}</div>}
    </Section>
  );
}
