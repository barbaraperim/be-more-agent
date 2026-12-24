/**
 * Calls to actions only BMO's own screen may take (music buttons, audio focus, Wi-Fi,
 * power). The `X-BMO-Local` header is what the backend checks (app/core/lan.py): another
 * web page cannot add it without a CORS preflight, which the backend never grants.
 */

export class ScreenApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(`${status} ${code}`);
    this.name = 'ScreenApiError';
  }
}

export async function screenCall<T>(
  path: string,
  body?: unknown,
  init: { method?: string; signal?: AbortSignal } = {},
): Promise<T> {
  const res = await fetch(path, {
    method: init.method ?? (body === undefined ? 'GET' : 'POST'),
    headers: {
      'X-BMO-Local': '1',
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: init.signal,
  });
  if (!res.ok) {
    let code = String(res.status);
    try {
      const data = (await res.json()) as { detail?: unknown };
      if (typeof data.detail === 'string') code = data.detail;
    } catch {
      // not JSON
    }
    throw new ScreenApiError(res.status, code);
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}
