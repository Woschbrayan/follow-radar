import { describe, expect, it } from 'vitest';
import manifest from '../public/manifest.json';
import pkg from '../package.json';
import { assertUnfollowed, foundInSearch, parseAccount, parseFollowedBy, parsePage, parseProfile, unwrap } from '../src/core/parse';
import { account } from './helpers';

const response = (status: number, body: unknown, redirectedToLogin = false) => () => unwrap({ status, body, redirectedToLogin });

describe('parse', () => {
  it('reads accounts and the next page', () => {
    const page = parsePage({ users: [{ pk: 12, username: 'ana', full_name: 'Ana' }, { broken: true }], next_max_id: 50 });
    expect(page.accounts.map((item) => item.id)).toEqual(['12']);
    expect(page.cursor).toBe('50');
    expect(parsePage({ users: [] }).cursor).toBeNull();
  });

  it('prefers string ids', () => {
    expect(parseAccount({ pk: 9007199254740993, pk_id: '9007199254740993', username: 'x' })?.id).toBe('9007199254740993');
  });

  it('rejects a page without a list instead of treating it as empty', () => {
    expect(() => parsePage({})).toThrow();
  });

  it.each([
    [response(429, null), 'rate_limit'],
    [response(401, { message: 'Please wait a few minutes before you try again.' }), 'rate_limit'],
    [response(400, { message: 'feedback_required', spam: true }), 'rate_limit'],
    [response(400, { message: 'checkpoint_required' }), 'challenge'],
    [response(200, null, true), 'login'],
    [response(200, null), 'unexpected'],
    [response(200, { status: 'fail' }), 'unexpected'],
  ])('classifies refusals (%#)', (run, kind) => {
    expect(run).toThrow(expect.objectContaining({ kind }));
  });

  it('names the refused step', () => {
    expect(() => unwrap({ status: 429, body: null, redirectedToLogin: false }, 'seguidores')).toThrow('(seguidores 429)');
  });

  it('does not take a missing answer for "does not follow"', () => {
    expect(parseFollowedBy({ friendship_statuses: { 1: { followed_by: true }, 2: { followed_by: false } } }, ['1', '2'])).toEqual(new Set(['1']));
    expect(() => parseFollowedBy({ friendship_statuses: { 1: {} } }, ['1'])).toThrow();
  });

  it('does not take missing profile numbers for zero', () => {
    expect(() => parseProfile({ data: { user: { biography: '' } } })).toThrow();
  });

  it('does not take an ignored search for "does not follow"', () => {
    const people = (count: number) => ({ accounts: Array.from({ length: count }, (_, index) => account(`p${index}`)), cursor: null });
    expect(foundInSearch(people(2), account('p1'))).toBe(true);
    expect(foundInSearch(people(0), account('x'))).toBe(false);
    expect(() => foundInSearch(people(25), account('x'))).toThrow();
    // "p" is short but the results are about it: the term was used.
    expect(foundInSearch(people(25), { id: 'z', username: 'p' })).toBe(false);
    expect(foundInSearch({ ...people(25), cursor: 'more' }, { id: 'z', username: 'p' })).toBeNull();
  });

  it('only accepts an unfollow Instagram confirms', () => {
    expect(() => assertUnfollowed({ friendship_status: { following: false } })).not.toThrow();
    expect(() => assertUnfollowed({ status: 'ok' })).toThrow();
  });

  it('keeps the manifest and package versions equal', () => {
    expect(manifest.version).toBe(pkg.version);
  });
});
