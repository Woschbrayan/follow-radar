import { describe, expect, it } from 'vitest';
import { toCsv } from '../src/core/csv';
import { missingFollowers, search } from '../src/core/lists';
import { account, scanOf } from './helpers';

describe('lists', () => {
  it('finds earlier followers that are absent now', () => {
    const previous = scanOf(['a', 'b'], [], { missing: [account('c')] });
    expect(missingFollowers(previous, scanOf(['a'], [])).map((item) => item.id)).toEqual(['b', 'c']);
    expect(missingFollowers(null, scanOf(['a'], []))).toEqual([]);
  });

  it('searches by user or name, ignoring accents', () => {
    const people = [account('1', { username: 'joao', fullName: 'João Conceição' }), account('2')];
    expect(search(people, 'conceicao')).toHaveLength(1);
    expect(search(people, '@joao')).toHaveLength(1);
  });

  it('exports safe CSV', () => {
    const csv = toCsv([account('1', { fullName: '=HYPERLINK("x")' })], { status: () => 'unknown', fakePercent: () => 10 });
    expect(csv).toContain('"A confirmar"');
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
  });
});
