/** Runs the work unless another Instagram tab is already running some. Returns false when it did not run. */
export async function exclusively(work: () => Promise<void>): Promise<boolean> {
  return navigator.locks.request('follow-radar-work', { ifAvailable: true }, async (lock) => {
    if (!lock) return false;
    await work();
    return true;
  });
}
