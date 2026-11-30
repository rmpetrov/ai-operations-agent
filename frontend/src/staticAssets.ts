function invalid(): never {
  throw new Error('Static asset could not be verified.');
}

export async function readLocal(path: string, limit: number, signal?: AbortSignal) {
  const res = await fetch(path, {
    signal,
    mode: 'same-origin',
    credentials: 'omit',
    redirect: 'error',
    cache: 'no-store',
  });
  if (!res.ok || !res.body || Number(res.headers.get('content-length')) > limit) invalid();
  const reader = res.body.getReader();
  const bytes = new Uint8Array(limit);
  let size = 0;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      if (size + chunk.value.byteLength > limit) {
        await reader.cancel();
        invalid();
      }
      bytes.set(chunk.value, size);
      size += chunk.value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }
  return bytes.slice(0, size);
}

export function decode(bytes: Uint8Array): unknown {
  const result: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  // Bound inspection of the arbitrary JSON value carried by an evidence item.
  const pending: [unknown, number][] = [[result, 0]];
  while (pending.length) {
    const [value, depth] = pending.pop()!;
    if (depth > 48) invalid();
    if (value && typeof value === 'object') {
      for (const child of Object.values(value)) pending.push([child, depth + 1]);
    }
  }
  return result;
}

export async function verifyDigest(bytes: Uint8Array<ArrayBuffer>, expected: string) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const hex = Array.from(digest, (value) => value.toString(16).padStart(2, '0')).join('');
  if (hex !== expected) invalid();
}
