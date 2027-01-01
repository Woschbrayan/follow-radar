// Chrome slows page timers down to one per minute in background tabs; worker timers keep their pace.
const pending = new Map<number, () => void>();
let worker: Worker | null = null;
let lastId = 0;

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL('./timer.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<number>) => pending.get(data)?.();
  }
  return worker;
}

export function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    const id = ++lastId;
    const settle = () => {
      pending.delete(id);
      signal.removeEventListener('abort', onAbort);
    };
    const onAbort = () => {
      settle();
      reject(signal.reason);
    };
    signal.addEventListener('abort', onAbort);
    pending.set(id, () => {
      settle();
      resolve();
    });
    getWorker().postMessage({ id, ms });
  });
}
