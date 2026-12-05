/**
 * Discover a live PaperThink standalone server base URL.
 * Checks PAPERREAD_BASE first, then probes default standalone loopback ports.
 */
const DEFAULT_PORTS = Array.from({ length: 12 }, (_, i) => 4318 + i);

async function probe(base) {
  try {
    const res = await fetch(`${base}/paperread/assets/health`, { signal: AbortSignal.timeout(2500) });
    if (!res.ok) return false;
    const data = await res.json();
    return !!(data && data.ok);
  } catch {
    return false;
  }
}

export async function detectPaperThinkBase() {
  if (process.env.PAPERREAD_BASE) {
    const base = String(process.env.PAPERREAD_BASE).replace(/\/$/, '');
    if (await probe(base)) return base;
  }
  for (const port of DEFAULT_PORTS) {
    const base = `http://127.0.0.1:${port}`;
    if (await probe(base)) return base;
  }
  throw new Error('未找到运行中的 PaperThink 服务；请先运行 node server.js，或用 --base / PAPERREAD_BASE 指定 http://127.0.0.1:<port>');
}
