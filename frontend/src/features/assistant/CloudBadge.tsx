import type { RouteView } from './assistantState';

const PROVIDER_LABELS: Record<string, string> = {
  groq: 'Groq',
  groq_reasoning: 'Groq',
  gemini: 'Gemini',
  ollama: 'Ollama',
  whisper_cpp: 'whisper.cpp',
  mock: 'simulado',
  commands: 'comando local',
};

const SENDS_LABELS: Record<RouteView['sends'][number], string> = {
  text: 'texto',
  image: 'imagem',
  audio: 'áudio',
};

export function providerLabel(name: string): string {
  return PROVIDER_LABELS[name] ?? name;
}

/** "texto e imagem", "áudio"… */
export function describeSends(sends: RouteView['sends']): string {
  const words = sends.map((s) => SENDS_LABELS[s]);
  if (words.length <= 1) return words[0] ?? '';
  return `${words.slice(0, -1).join(', ')} e ${words[words.length - 1]}`;
}

/**
 * On the screen while the current answer goes to a cloud provider: which one and what is
 * sent (text, image, audio). Nothing is shown for local providers.
 */
export function CloudBadge({ route }: { route: RouteView | null }) {
  if (!route?.cloud) return null;
  const what = describeSends(route.sends);
  return (
    <div
      className="cloud-badge"
      role="status"
      title={`Enviando ${what} para ${providerLabel(route.provider)} (nuvem)`}
    >
      <span aria-hidden="true">☁</span> {providerLabel(route.provider)} · {what}
    </div>
  );
}
