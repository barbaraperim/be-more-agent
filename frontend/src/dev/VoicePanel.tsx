import { useEffect, useRef, useState } from 'react';
import { ApiError, assistantApi } from '../features/assistant/api';
import {
  MIC_ERROR_LINES,
  MicRecorder,
  listMicrophones,
  micErrorFrom,
} from '../features/voice/recorder';
import {
  voiceSettings,
  useVoiceSettings,
  type BmoVoiceOverrides,
  type VoiceSettings,
} from '../features/voice/settings';
import { speechConfig, useVoiceStatus, voiceController } from '../features/voice/useVoice';
import type { VoiceInfo } from '../features/voice/tts';

const SAMPLE = 'Oi! Eu sou o BMO. Vamos jogar alguma coisa?';

/** Dashboard section "Voz" (milestone 2): listening, speaking and the playback log. */
export function VoicePanel({ open }: { open: boolean }) {
  const voice = useVoiceStatus();
  const settings = useVoiceSettings();
  const [voices, setVoices] = useState<VoiceInfo[]>([]);
  const [mics, setMics] = useState<{ id: string; label: string }[]>([]);
  const [probe, setProbe] = useState<string | null>(null);
  const testing = useRef<MicRecorder | null>(null);
  const config = speechConfig();

  useEffect(() => {
    const load = () => setVoices(voiceController().voices() ?? []);
    load();
    // Chrome fills the voice list asynchronously.
    if (typeof speechSynthesis === 'undefined') return;
    speechSynthesis.addEventListener('voiceschanged', load);
    return () => speechSynthesis.removeEventListener('voiceschanged', load);
  }, []);
  useEffect(() => {
    listMicrophones().then(setMics, () => setMics([]));
  }, [voice?.mic]);

  const set = (patch: Partial<VoiceSettings>) => voiceSettings.set(patch);
  const ptBr = voices.filter((v) => v.lang.toLowerCase().startsWith('pt'));

  /** Record 3 s and transcribe on the backend, outside the conversation. */
  const testMic = async () => {
    if (testing.current) return;
    const rec = new MicRecorder();
    testing.current = rec;
    setProbe('Gravando 3 s…');
    try {
      await rec.start({ deviceId: settings.micDeviceId, vad: { noSpeechMs: 60_000 } });
      await new Promise((r) => setTimeout(r, 3000));
      const wav = await rec.stop();
      setProbe('Transcrevendo…');
      const out = await assistantApi.transcribe(wav);
      setProbe(`${out.provider}: “${out.text || '(nada)'}”`);
    } catch (err) {
      rec.abort();
      setProbe(err instanceof ApiError ? err.message : MIC_ERROR_LINES[micErrorFrom(err).reason]);
    } finally {
      testing.current = null;
    }
  };

  return (
    <details className="dash-section" open={open}>
      <summary>Voz</summary>
      <dl className="kv">
        <dt>Microfone</dt>
        <dd>
          {voice.mic === 'off' ? 'desligado' : voice.mic}
          {voice.interim && <> · “{voice.interim}”</>}
        </dd>
        <dt>Reconhecimento</dt>
        <dd>
          {voice.sttMode === 'browser'
            ? 'navegador (Web Speech — o Chrome envia o áudio ao Google)'
            : `backend: ${config.backendStt.name} ${config.backendStt.local ? '(local)' : '(nuvem)'}`}
          {voice.sttMode === 'backend' && !config.backendStt.configured && (
            <span className="bad"> não configurado</span>
          )}
        </dd>
        <dt>Síntese</dt>
        <dd>
          {voice.tts}
          {voice.talking && ' · falando'}
        </dd>
      </dl>

      <div className="row">
        <button
          onClick={() =>
            void (voice.mic === 'off' ? voiceController().start(false) : voiceController().finish())
          }
        >
          {voice.mic === 'off' ? 'Falar com o BMO' : 'Terminar'}
        </button>
        <button disabled={voice.mic === 'off'} onClick={() => voiceController().cancel()}>
          Cancelar
        </button>
        <span className="muted">Ou segure A (Z / espaço) com o rosto do BMO na tela.</span>
      </div>

      <label className="field">
        Reconhecimento de fala
        <select
          value={settings.sttMode ?? ''}
          onChange={(e) => set({ sttMode: (e.target.value || null) as VoiceSettings['sttMode'] })}
        >
          <option value="">padrão do backend ({config.sttMode})</option>
          <option value="browser">navegador (Web Speech)</option>
          <option value="backend">backend (envia a gravação)</option>
        </select>
      </label>
      <label className="field">
        Microfone
        <select
          value={settings.micDeviceId ?? ''}
          onChange={(e) => set({ micDeviceId: e.target.value || null })}
        >
          <option value="">padrão do sistema</option>
          {mics.map((m) => (
            <option key={m.id} value={m.id}>
              {m.label}
            </option>
          ))}
        </select>
      </label>
      <div className="row">
        <button onClick={() => void testMic()}>Testar microfone (3 s → backend)</button>
        {probe && <span className="muted">{probe}</span>}
      </div>

      <WakeWordSettings />
      <BmoVoiceSettings />

      <label className="field">
        Saída
        <select
          value={settings.tts ?? ''}
          onChange={(e) => set({ tts: (e.target.value || null) as VoiceSettings['tts'] })}
        >
          <option value="">padrão do backend ({config.ttsProvider})</option>
          <option value="browser">voz do navegador</option>
          <option value="text">só texto</option>
        </select>
      </label>
      <label className="field">
        Voz
        <select
          value={settings.voiceId ?? ''}
          onChange={(e) => set({ voiceId: e.target.value || null })}
        >
          <option value="">automática (pt-BR)</option>
          {(ptBr.length ? ptBr : voices).map((v) => (
            <option key={v.id} value={v.id}>
              {v.name} ({v.lang}
              {v.local ? '' : ', online'})
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <input
          type="checkbox"
          checked={settings.thinkingSounds}
          onChange={(e) => set({ thinkingSounds: e.target.checked })}
        />{' '}
        “Hmmm…” às vezes enquanto pensa
      </label>
      {(['rate', 'pitch', 'volume'] as const).map((k) => (
        <label key={k} className="field">
          {k === 'rate' ? 'Velocidade' : k === 'pitch' ? 'Tom' : 'Volume'} {settings[k].toFixed(2)}
          <input
            type="range"
            min={k === 'volume' ? 0 : 0.5}
            max={k === 'volume' ? 1 : 2}
            step={0.05}
            value={settings[k]}
            onChange={(e) => set({ [k]: Number(e.target.value) })}
          />
        </label>
      ))}
      <div className="row">
        <button
          onClick={() =>
            void voiceController()
              ?.preview(SAMPLE)
              .catch(() => undefined)
          }
        >
          Testar voz
        </button>
        <button disabled={!voice.talking} onClick={() => voiceController().silence()}>
          Parar
        </button>
      </div>

      <ol className="tool-log">
        {voice.log.length === 0 && <li className="muted">Nenhuma fala ainda.</li>}
        {[...voice.log].reverse().map((e, i) => (
          <li key={`${e.requestId}-${voice.log.length - i}`}>
            <code>{e.name}</code>
            {e.chunk && <span className="muted"> “{e.chunk}”</span>}
            {e.error && <span className="bad"> {e.error}</span>}
          </li>
        ))}
      </ol>
    </details>
  );
}

const WAKE_PHASES = {
  off: 'desligada',
  loading: 'carregando os modelos…',
  listening: 'esperando',
  unavailable: 'indisponível',
  error: 'erro',
} as const;

/** "Hey BMO" (milestone 5): on/off, sensitivity and a live score meter. */
function WakeWordSettings() {
  const voice = useVoiceStatus();
  const settings = useVoiceSettings();
  const [score, setScore] = useState(0);
  const [peak, setPeak] = useState(0);

  useEffect(() => {
    if (voice.wake !== 'listening') return;
    setPeak(0);
    const id = setInterval(() => {
      const s = voiceController().wakeScore();
      setScore(s);
      setPeak((p) => Math.max(p, s));
    }, 150);
    return () => clearInterval(id);
  }, [voice.wake]);

  return (
    <fieldset className="field">
      <legend>Palavra de ativação</legend>
      <label>
        <input
          type="checkbox"
          checked={settings.wakeWord}
          onChange={(e) => voiceSettings.set({ wakeWord: e.target.checked })}
        />{' '}
        Ouvir “Hey BMO” com o rosto na tela
      </label>
      <div className="muted">
        {WAKE_PHASES[voice.wake]}
        {voice.wakeLabel && voice.wake === 'listening' && <> · modelo: {voice.wakeLabel}</>}
        {voice.wakeError && <span className="bad"> {voice.wakeError}</span>}
        {voice.wakeError === 'modelos não encontrados' && <> · rode make wakeword</>}
      </div>
      {voice.wake === 'listening' && (
        <div className="muted">
          pontuação {score.toFixed(2)} · máx. {peak.toFixed(2)}
        </div>
      )}
      <label>
        Sensibilidade (limiar {settings.wakeThreshold.toFixed(2)}; menor acorda mais fácil)
        <input
          type="range"
          min={0.1}
          max={0.9}
          step={0.05}
          value={settings.wakeThreshold}
          onChange={(e) => voiceSettings.set({ wakeThreshold: Number(e.target.value) })}
        />
      </label>
      <div className="muted">
        Roda aqui na tela (WebAssembly): o áudio não é gravado nem enviado. Desliga em jogos, no
        modo dormir e enquanto o BMO fala.
      </div>
    </fieldset>
  );
}

const BMO_VOICE_SLIDERS = [
  { key: 'pitchHz', label: 'Tom', min: 150, max: 450, step: 5, unit: ' Hz' },
  { key: 'intonation', label: 'Entonação', min: 0.6, max: 2.2, step: 0.05, unit: '×' },
  {
    key: 'timbre',
    label: 'Timbre (maior = menor, mais brinquedo)',
    min: 0.9,
    max: 1.5,
    step: 0.02,
    unit: '×',
  },
  {
    key: 'length',
    label: 'Ritmo (maior = mais devagar)',
    min: 0.8,
    max: 1.5,
    step: 0.05,
    unit: '×',
  },
] as const;

/** BMO's voice effect on Piper (backend bmo_voice.py): on/off and fine tuning by ear. */
function BmoVoiceSettings() {
  const settings = useVoiceSettings();
  const config = speechConfig();
  const effect = config.bmoVoice;
  if (!effect) return null;
  const d = effect.defaults;
  const o = settings.bmoVoice;
  const set = (patch: BmoVoiceOverrides) =>
    voiceSettings.set({ bmoVoice: { ...settings.bmoVoice, ...patch } });
  const enabled = o.enabled ?? d.enabled;
  const usingPiper = (settings.tts ?? config.ttsProvider) === 'piper';

  return (
    <fieldset className="field">
      <legend>Voz do BMO (efeito sobre o Piper)</legend>
      {!effect.available && <div className="bad">{effect.note}</div>}
      {!usingPiper && (
        <div className="muted">Só vale com a saída Piper (PIPER_MODEL configurado).</div>
      )}
      <label>
        <input
          type="checkbox"
          checked={enabled}
          disabled={!effect.available}
          onChange={(e) => set({ enabled: e.target.checked })}
        />{' '}
        Ligado
      </label>
      {BMO_VOICE_SLIDERS.map((sl) => {
        const value = o[sl.key] ?? d[sl.key];
        return (
          <label key={sl.key}>
            {sl.label}: {sl.key === 'pitchHz' ? value.toFixed(0) : value.toFixed(2)}
            {sl.unit}
            <input
              type="range"
              min={sl.min}
              max={sl.max}
              step={sl.step}
              value={value}
              disabled={!effect.available || !enabled}
              onChange={(e) => set({ [sl.key]: Number(e.target.value) })}
            />
          </label>
        );
      })}
      <label>
        <input
          type="checkbox"
          checked={o.presence ?? d.presence}
          disabled={!effect.available || !enabled}
          onChange={(e) => set({ presence: e.target.checked })}
        />{' '}
        Som de alto-falante pequeno
      </label>
      <div className="row">
        <button
          disabled={Object.keys(o).length === 0}
          onClick={() => voiceSettings.set({ bmoVoice: {} })}
        >
          Voltar ao padrão
        </button>
        <span className="muted">Use “Testar voz” abaixo para ouvir.</span>
      </div>
    </fieldset>
  );
}
