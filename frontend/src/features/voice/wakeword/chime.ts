/**
 * BMO heard its name: a short rising "bi-bip" before the microphone opens, so the person
 * knows it is their turn to talk. Synthesized (no file to ship); resolves when it ends.
 */
export async function wakeChime(volume = 0.25): Promise<void> {
  if (typeof AudioContext === 'undefined') return;
  const ctx = new AudioContext();
  try {
    const t = ctx.currentTime + 0.02;
    const notes: [number, number][] = [
      [880, 0],
      [1320, 0.11],
    ];
    for (const [freq, at] of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0, t + at);
      gain.gain.linearRampToValueAtTime(volume * 0.4, t + at + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, t + at + 0.09);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t + at);
      osc.stop(t + at + 0.1);
    }
    await new Promise((r) => setTimeout(r, 260));
  } finally {
    void ctx.close().catch(() => undefined);
  }
}
