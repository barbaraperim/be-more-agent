import type { VoiceStatus } from './controller';

/**
 * Always visible while the microphone is open (privacy: the user must see BMO listening).
 * Shows the live level, the words recognized so far, and how to stop.
 */
export function MicIndicator({ voice }: { voice: VoiceStatus }) {
  if (voice.mic === 'off') return <WakeIndicator voice={voice} />;
  const level = Math.min(1, voice.level * 8);
  const hint =
    voice.mic === 'sending'
      ? 'Entendendo…'
      : voice.hold
        ? 'Solte A quando terminar · B cancela'
        : 'Fale… (A de novo termina · B cancela)';
  return (
    <div className="mic" role="status" aria-live="polite">
      <span className={`mic-dot mic-${voice.mic}`} aria-hidden="true" />
      <span className="mic-label">{voice.mic === 'sending' ? 'Microfone fechado' : 'Ouvindo'}</span>
      {voice.sttMode === 'backend' && voice.mic === 'recording' && (
        <span className="mic-level" aria-hidden="true">
          <span style={{ transform: `scaleX(${level.toFixed(3)})` }} />
        </span>
      )}
      <span className="mic-hint">{hint}</span>
      {voice.interim && <span className="mic-interim">“{voice.interim}”</span>}
    </div>
  );
}

/**
 * The microphone is open for the wake word only (privacy: visible, but quieter than the
 * red "Ouvindo"; nothing is recorded or sent).
 */
function WakeIndicator({ voice }: { voice: VoiceStatus }) {
  if (voice.wake !== 'listening') return null;
  return (
    <div className="wake" role="status" title="O microfone só procura “Hey BMO”, aqui mesmo">
      <span className="wake-dot" aria-hidden="true" />
      <span>{voice.wakeLabel?.startsWith('Hey BMO') ? '“Hey BMO”' : 'esperando a palavra'}</span>
    </div>
  );
}
