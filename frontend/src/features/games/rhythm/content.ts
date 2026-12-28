import type { RhythmDifficulty, RhythmLane } from './types';

/** Player-facing text of the rhythm minigame (pt-BR). */

export const DIFFICULTY_LABELS: Readonly<Record<RhythmDifficulty, string>> = {
  tranquilo: 'Tranquilo',
  animado: 'Animado',
  insano: 'Insano',
};

/** Lane colours (from the concept art) — never the only cue: every lane has its arrow. */
export const LANE_COLORS: Readonly<Record<RhythmLane, number>> = {
  left: 0xb79acc,
  down: 0x91bfa9,
  up: 0xe6b67d,
  right: 0x8baecf,
};

export const RHYTHM_COLORS = {
  background: 0x191720,
  laneA: 0x302b3c,
  laneB: 0x282432,
  receptor: 0x3d3549,
  ink: 0x28232f,
  playhead: 0xf3dfb2,
  text: 0xf3dfb2,
  muted: 0x9a90a8,
} as const;

export const RHYTHM_TEXT = {
  recordPlayer: 'Toca-discos',
  speaker: 'Caixinha de som',
  newRecord: 'Novo disco descoberto!',
  collected: 'Novo disco na coleção!',
  collectionTitle: 'Coleção de Discos',
  songSelect: 'Escolha uma música',
  noSongs: 'Nenhuma música para dançar aqui ainda.',
  actions: {
    preview: 'Ouvir prévia',
    play: 'Jogar',
    difficulty: 'Alterar dificuldade',
    listen: 'Ouvir',
    dance: 'Dançar',
    danceWithBabi: 'Dançar com a Babi',
    listenWithBabi: 'Ouvir com a Babi no sofá',
    back: 'Voltar',
    settings: 'Configurações de ritmo',
  },
  modes: { listen: 'Ouvir', rhythm: 'Ritmo' },
  listenOnly: 'Só para ouvir',
  missingAudio: 'Gravação não encontrada',
  /** Short tag for the song list (one line). */
  noAudioTag: 'sem gravação',
  personalBest: (score: string, acc: string) => `Recorde: ${score} · ${acc}`,
  noBest: 'Sem recorde ainda',
  loading: 'Preparando a pista...',
  loadFailed: 'Não deu para carregar esta música.',
  badBeatmap: 'O mapa de notas desta música tem problemas.',
  countdown: ['3', '2', '1', 'Vai!'],
  pause: {
    title: 'Pausa',
    resume: 'Continuar',
    restart: 'Recomeçar',
    settings: 'Configurações de ritmo',
    quit: 'Sair da música',
  },
  quitConfirm: 'Sair desta música? Ela não conta para o recorde.',
  results: {
    title: 'Resultado',
    newBest: 'Novo recorde pessoal!',
    again: 'Jogar novamente',
    other: 'Escolher outra música',
    keepListening: 'Continuar ouvindo',
    back: 'Voltar',
    babi: 'Essa foi divertida!',
    challenge: (title: string) => `Desafio concluído: ${title}`,
    /** Several at once share one line (the results screen has room for three). */
    challenges: (titles: readonly string[]) =>
      titles.length === 1
        ? `Desafio concluído: ${titles[0]}`
        : `Desafios concluídos: ${titles.join(', ')}`,
    saving: 'Salvando...',
    saveFailed: 'Não deu para salvar agora. O jogo tenta de novo sozinho.',
  },
  listening: 'Ouvindo',
  stopListening: 'B: parar',
  settings: {
    title: 'Configurações de ritmo',
    offset: (v: string) => `Ajuste de sincronização: ${v}`,
    calibrate: 'Calibrar ritmo',
    speed: (v: number) => `Velocidade das notas: ${v}`,
    effects: (v: string) => `Intensidade dos efeitos: ${v}`,
    music: (v: string) => `Volume da música: ${v}`,
    sfx: (v: string) => `Volume dos efeitos: ${v}`,
    back: 'Voltar',
    effectNames: { full: 'completa', reduced: 'reduzida', off: 'desligada' },
    adjustHint: '< > ajustar   A: ok',
  },
  calibration: {
    title: 'Calibrar ritmo',
    intro: [
      'Um metrônomo vai tocar.',
      'Aperte A junto com cada batida, ouvindo o som (não olhando a tela).',
    ],
    press: 'Aperte A em cada batida',
    tooFew: 'Poucas batidas para medir. Vamos tentar de novo?',
    result: (v: string) => `Seu ajuste: ${v}`,
    save: 'Usar este ajuste',
    retry: 'Tentar de novo',
    manual: 'Ajustar manualmente',
    back: 'Voltar',
    saved: 'Ajuste salvo neste aparelho.',
  },
  challenge: {
    title: 'Desafio de ritmo',
    done: '(feito)',
    pickSong: 'Escolha a música do desafio',
  },
} as const;

export const CLASS_TEXT_NOTE = 'Ninguém reprova na pista: não existe barra de vida aqui.';
