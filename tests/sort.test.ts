import { describe, expect, it } from 'vitest';
import type { FollowStatus } from '../src/core/check';
import { isSort, nextSort, sortAccounts, type Sort } from '../src/core/sort';
import { account } from './helpers';

const people = [
  account('1', { username: 'carla', fullName: 'Érica' }),
  account('2', { username: 'ana10', fullName: '' }),
  account('3', { username: 'ana9', fullName: 'Zeca', verified: true }),
  account('4', { username: 'bruno', fullName: 'Fábio' }),
];
const facts = { status: (id: string) => (id === '1' || id === '3' ? 'follows' : id === '2' ? 'unknown' : 'not_following') as FollowStatus, fakePercent: (id: string) => Number(id) * 10 };
const order = (sort: Sort) => sortAccounts(people, sort, facts).map((item) => item.id).join('');

describe('sortAccounts', () => {
  it.each<[Sort, string]>([
    ['default', '1234'],
    ['username:asc', '3241'],
    ['username:desc', '1423'],
    ['name:asc', '1432'],
    ['name:desc', '3412'],
    ['follows:asc', '4213'],
    ['follows:desc', '1324'],
    ['fake:desc', '4321'],
    ['verified', '3124'],
  ])('%s', (sort, expected) => expect(order(sort)).toBe(expected));

  it('leaves the original list untouched', () => {
    order('fake:desc');
    expect(people.map((item) => item.id).join('')).toBe('1234');
  });

  it('cycles through both directions and back', () => {
    const first = nextSort('username:asc', 'fake');
    const second = nextSort(first, 'fake');
    expect([first, second, nextSort(second, 'fake')]).toEqual(['fake:desc', 'fake:asc', 'default']);
  });

  it('rejects unknown saved values', () => {
    expect([isSort('fake:desc'), isSort('toString'), isSort(null)]).toEqual([true, false, false]);
  });
});
