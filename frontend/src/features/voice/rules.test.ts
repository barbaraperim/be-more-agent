import { describe, expect, it } from 'vitest';
import { pushToTalkAllowed, wakeWordAllowed } from './rules';

describe('when the screen may listen', () => {
  it('A is push-to-talk only on the face: never while resting', () => {
    expect(pushToTalkAllowed(null, 'companion')).toBe(true);
    expect(pushToTalkAllowed(null, 'sleep')).toBe(false); // the first button only wakes BMO
    expect(pushToTalkAllowed(null, 'music')).toBe(false);
    expect(pushToTalkAllowed(null, 'video')).toBe(false); // A is play/pause there
    expect(pushToTalkAllowed(null, 'settings')).toBe(false);
    expect(pushToTalkAllowed('overworld', 'game')).toBe(false);
  });

  it('"Hey BMO" wakes BMO from rest (flow 22), and still never in a game or a conversation', () => {
    expect(wakeWordAllowed(true, null, 'sleep', 'sleeping')).toBe(true);
    expect(wakeWordAllowed(true, null, 'companion', 'idle')).toBe(true);
    expect(wakeWordAllowed(true, null, 'music', 'idle')).toBe(true);
    expect(wakeWordAllowed(true, null, 'video', 'idle')).toBe(true); // pauses the video
    expect(wakeWordAllowed(true, null, 'companion', 'speaking')).toBe(false);
    expect(wakeWordAllowed(true, null, 'settings', 'idle')).toBe(false);
    expect(wakeWordAllowed(true, 'overworld', 'game', 'idle')).toBe(false);
    expect(wakeWordAllowed(false, null, 'sleep', 'sleeping')).toBe(false);
  });
});
