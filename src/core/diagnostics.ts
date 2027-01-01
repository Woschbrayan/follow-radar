/** Technical facts about one answer from Instagram. Never holds names, ids or any other content. */
export interface Trace {
  step: string;
  status: number;
  ms: number;
  shape: string;
}

const MAX_TRACES = 400;
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
/** Field names only. Keys made of digits are account ids, so they are replaced. */
const keys = (value: unknown) =>
  isObject(value) ? [...new Set(Object.keys(value).map((key) => (/\d{3,}/.test(key) ? '<id>' : key)))].slice(0, 25).join(',') : typeof value;

export function describeBody(body: unknown): string {
  if (!isObject(body)) return 'not JSON';
  const parts = [`fields=${keys(body)}`];
  if (Array.isArray(body.users)) {
    const first = body.users[0] as unknown;
    parts.push(`users=${body.users.length}`, `cursor=${body.next_max_id == null ? 'none' : typeof body.next_max_id}`);
    if (isObject(first) && isObject(first.friendship_status)) parts.push(`user.friendship_status=${keys(first.friendship_status)}`);
  }
  if (isObject(body.friendship_statuses)) parts.push(`friendship_statuses[]=${keys(Object.values(body.friendship_statuses)[0])}`);
  if ('followed_by' in body) parts.push(`followed_by=${String(body.followed_by)}`);
  return parts.join(' ');
}

export function addTrace(traces: Trace[], trace: Trace): void {
  traces.push(trace);
  if (traces.length > MAX_TRACES) traces.shift();
}

export function report(header: Record<string, string | number | boolean | null>, traces: Trace[]): string {
  const totals = new Map<string, number>();
  for (const { step, status } of traces) totals.set(`${step} ${status}`, (totals.get(`${step} ${status}`) ?? 0) + 1);
  // Equal answers in a row are counted instead of repeated.
  const lines: { text: string; count: number }[] = [];
  for (const { step, status, shape } of traces) {
    const text = `${step} ${status} ${shape}`;
    const last = lines.at(-1);
    if (last?.text === text) last.count += 1;
    else lines.push({ text, count: 1 });
  }
  return [
    'Follow Radar',
    ...Object.entries(header).map(([name, value]) => `${name}: ${value}`),
    '',
    ...[...totals].map(([name, count]) => `${name}: ${count}x`),
    '',
    ...lines.slice(-120).map(({ text, count }) => (count > 1 ? `${text} (${count}x)` : text)),
  ].join('\n');
}
