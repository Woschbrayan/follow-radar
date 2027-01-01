import { describe, expect, it } from 'vitest';
import { toCsv } from '../src/core/csv';
import { nonFollowers, search, updateLost } from '../src/core/lists';
import { account, scanOf } from './helpers';

const ids = (entries: { account: { id: string } }[]) => entries.map((entry) => entry.account.id);

describe('lists', () => {
  it('finds who does not follow back', () => {
    expect(nonFollowers(scanOf(['a', 'b'], ['b', 'c'])).map((item) => item.id)).toEqual(['c']);
  });

  it('trusts Instagram when it says an account follows back', () => {
    const scan = scanOf(['a'], ['b']);
    scan.following.push(account('c', { followsViewer: true }));
    expect(nonFollowers(scan).map((item) => item.id)).toEqual(['b']);
  });

  it('records lost followers and removes the ones who came back', () => {
    const lost = updateLost([], scanOf(['a', 'b'], []), scanOf(['a'], [], { finishedAt: 5 }));
    expect(lost).toEqual([{ account: account('b'), noticedAt: 5 }]);
    expect(ids(updateLost(lost, scanOf(['a'], []), scanOf(['b'], [])))).toEqual(['a']);
  });

  it('never reports lost followers from a partial scan', () => {
    expect(updateLost([], scanOf(['a', 'b'], []), scanOf([], [], { complete: false }))).toEqual([]);
    expect(updateLost([], scanOf(['a', 'b'], [], { complete: false }), scanOf(['a'], []))).toEqual([]);
  });

  it('searches by user or name, ignoring accents', () => {
    const people = [account('1', { username: 'joao', fullName: 'João Conceição' }), account('2')];
    expect(search(people, 'conceicao')).toHaveLength(1);
    expect(search(people, '@joao')).toHaveLength(1);
  });

  it('exports safe CSV', () => {
    const csv = toCsv([account('1', { fullName: '=HYPERLINK("x")' })], { followsYou: () => true, fakePercent: () => 10 });
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
  });
});
