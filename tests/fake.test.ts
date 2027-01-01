import { describe, expect, it } from 'vitest';
import { estimateFake, SUSPICIOUS_FROM } from '../src/core/fake';
import { account } from './helpers';

const person = account('1', { username: 'ana.prado', fullName: 'Ana Prado', avatar: 'https://x/photo.jpg' });
const empty = account('2', { username: 'user83920175', avatar: '' });

describe('estimateFake', () => {
  it('keeps an ordinary profile low and an empty one high', () => {
    expect(estimateFake(person).percent).toBeLessThan(15);
    expect(estimateFake(empty).percent).toBeGreaterThanOrEqual(SUSPICIOUS_FROM);
  });

  it('does not flag an account for a single signal', () => {
    for (const change of [{ avatar: '' }, { username: 'ana1990' }, { fullName: '' }, { username: 'ana2839201' }]) {
      expect(estimateFake({ ...person, ...change }).percent).toBeLessThan(SUSPICIOUS_FROM);
    }
  });

  it('moves in both directions with the profile details', () => {
    const active = { posts: 90, followers: 500, following: 400, hasBio: true };
    const bot = { posts: 0, followers: 9, following: 2000, hasBio: false };
    expect(estimateFake(empty, active).percent).toBeLessThan(estimateFake(empty).percent);
    expect(estimateFake(person, bot).percent).toBeGreaterThanOrEqual(SUSPICIOUS_FROM);
  });

  it('never claims certainty and trusts verified accounts', () => {
    const worst = { posts: 0, followers: 0, following: 5000, hasBio: false };
    expect(estimateFake(empty, worst).percent).toBe(95);
    expect(estimateFake({ ...empty, verified: true }, worst).percent).toBe(1);
  });
});
