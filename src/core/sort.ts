import type { FollowStatus } from './check';
import type { Account } from './types';

export type SortColumn = 'username' | 'name' | 'follows' | 'fake';
export type Sort = 'default' | 'verified' | `${SortColumn}:${'asc' | 'desc'}`;

export const SORT_LABELS: Record<Sort, string> = {
  default: 'Ordem original',
  'username:asc': 'Usuário de A a Z',
  'username:desc': 'Usuário de Z a A',
  'name:asc': 'Nome de A a Z',
  'name:desc': 'Nome de Z a A',
  'follows:asc': 'Não seguem você primeiro',
  'follows:desc': 'Seguem você primeiro',
  'fake:desc': 'Maior chance de fake',
  'fake:asc': 'Menor chance de fake',
  verified: 'Verificados primeiro',
};

export const isSort = (value: unknown): value is Sort => typeof value === 'string' && Object.hasOwn(SORT_LABELS, value);

/** First click uses the most useful direction, the second reverses it, the third goes back to the original order. */
export function nextSort(current: Sort, column: SortColumn): Sort {
  const first: Sort = column === 'fake' ? 'fake:desc' : `${column}:asc`;
  const second: Sort = column === 'fake' ? 'fake:asc' : `${column}:desc`;
  return current === first ? second : current === second ? 'default' : first;
}

interface Facts {
  status: (id: string) => FollowStatus;
  fakePercent: (id: string) => number;
}

const RANK: Record<FollowStatus, number> = { not_following: 0, unknown: 1, follows: 2 };

const { compare } = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true });

/** Ties keep the original order. */
export function sortAccounts(accounts: Account[], sort: Sort, { status, fakePercent }: Facts): Account[] {
  if (sort === 'default') return accounts;
  if (sort === 'verified') return accounts.toSorted((a, b) => Number(b.verified) - Number(a.verified));
  const [column, direction] = sort.split(':') as [SortColumn, 'asc' | 'desc'];
  const sign = direction === 'asc' ? 1 : -1;
  return accounts.toSorted((a, b) => {
    switch (column) {
      case 'username':
        return sign * compare(a.username, b.username);
      case 'name': {
        const [left, right] = [a.fullName.trim(), b.fullName.trim()];
        // Accounts without a name go last in both directions.
        if (!left || !right) return Number(!left) - Number(!right);
        return sign * compare(left, right);
      }
      case 'follows':
        return sign * (RANK[status(a.id)] - RANK[status(b.id)]);
      case 'fake':
        return sign * (fakePercent(a.id) - fakePercent(b.id));
    }
  });
}
