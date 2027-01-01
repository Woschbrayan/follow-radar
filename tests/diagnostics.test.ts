import { describe, expect, it } from 'vitest';
import { describeBody, report, type Trace } from '../src/core/diagnostics';

describe('diagnostics', () => {
  it('describes answers without names or ids', () => {
    const page = { users: [{ pk: '123456', username: 'secret.name', friendship_status: { following: true } }], next_max_id: 'cursor123', status: 'ok' };
    const statuses = { friendship_statuses: { '123456': { following: true } } };
    const text = `${describeBody(page)} ${describeBody(statuses)} ${describeBody({ 987654: 1 })}`;
    expect(text).toContain('users=1');
    expect(text).toContain('cursor=string');
    expect(text).toContain('user.friendship_status=following');
    expect(text).not.toMatch(/secret|123|987/);
  });

  it('groups equal answers', () => {
    const trace: Trace = { step: 'search', status: 200, ms: 5, shape: 'users=0' };
    expect(report({ version: '1' }, [trace, trace, trace])).toContain('search 200 users=0 (3x)');
  });
});
