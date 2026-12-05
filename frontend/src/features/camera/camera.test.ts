import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CameraError,
  cameraActivity,
  cameraApi,
  cameraFailure,
  fitWithin,
  openCamera,
} from './camera';

describe('camera helpers', () => {
  it('fits a frame inside the box, keeping the aspect ratio, never upscaling', () => {
    expect(fitWithin(1280, 720, 768)).toEqual({ width: 768, height: 432 });
    expect(fitWithin(720, 1280, 768)).toEqual({ width: 432, height: 768 });
    expect(fitWithin(640, 480, 768)).toEqual({ width: 640, height: 480 });
    expect(fitWithin(5000, 1, 100)).toEqual({ width: 100, height: 1 });
  });

  it('maps browser errors to reasons BMO can explain', () => {
    const named = (name: string) => Object.assign(new Error(name), { name });
    expect(cameraFailure(named('NotAllowedError'))).toBe('denied');
    expect(cameraFailure(named('NotFoundError'))).toBe('missing');
    expect(cameraFailure(named('NotReadableError'))).toBe('busy');
    expect(cameraFailure(new CameraError('insecure'))).toBe('insecure');
    expect(cameraFailure('weird')).toBe('failed');
  });

  it('asks for video only, and explains a missing API', async () => {
    const getUserMedia = vi.fn().mockResolvedValue('stream');
    await openCamera({ isSecureContext: true, mediaDevices: { getUserMedia } });
    expect(getUserMedia.mock.calls[0]?.[0]).toMatchObject({ audio: false });
    await expect(openCamera({ isSecureContext: false })).rejects.toMatchObject({
      reason: 'insecure',
    });
    await expect(openCamera({ isSecureContext: true, mediaDevices: {} })).rejects.toMatchObject({
      reason: 'unsupported',
    });
    const denied = vi
      .fn()
      .mockRejectedValue(Object.assign(new Error('no'), { name: 'NotAllowedError' }));
    await expect(
      openCamera({ isSecureContext: true, mediaDevices: { getUserMedia: denied } }),
    ).rejects.toMatchObject({ reason: 'denied' });
  });

  it('tracks whether the camera is on, for the indicator', () => {
    const seen: boolean[] = [];
    const off = cameraActivity.subscribe((on) => seen.push(on));
    cameraActivity.acquire();
    cameraActivity.acquire();
    cameraActivity.release();
    expect(cameraActivity.active).toBe(true);
    cameraActivity.release();
    cameraActivity.release(); // never negative
    off();
    expect(cameraActivity.active).toBe(false);
    expect(seen).toEqual([true, true, true, false, false]);
  });
});

describe('camera upload', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('posts the frame as raw JPEG with its size, and failures as a reason', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetch);
    const data = new Blob([new Uint8Array([0xff, 0xd8, 0xff])], { type: 'image/jpeg' });
    await cameraApi.sendFrame('abc1', { mimeType: 'image/jpeg', width: 640, height: 480, data });
    expect(fetch.mock.calls[0]?.[0]).toBe('/api/camera/frames/abc1?width=640&height=480');
    expect(fetch.mock.calls[0]?.[1]).toMatchObject({
      method: 'POST',
      headers: { 'Content-Type': 'image/jpeg' },
      body: data,
    });
    await cameraApi.sendFailure('abc1', 'denied');
    expect(fetch.mock.calls[1]?.[0]).toBe('/api/camera/frames/abc1/error');
    expect(JSON.parse(fetch.mock.calls[1]?.[1]?.body as string)).toEqual({ reason: 'denied' });
  });

  it('reports a refused upload', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('gone', { status: 404 })));
    const data = new Blob([]);
    await expect(
      cameraApi.sendFrame('abc1', { mimeType: 'image/jpeg', width: 1, height: 1, data }),
    ).rejects.toThrow('404');
  });
});
