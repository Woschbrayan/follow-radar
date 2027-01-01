import type { FollowStatus } from './check';
import type { Account } from './types';

interface Columns {
  status: (id: string) => FollowStatus;
  fakePercent: (id: string) => number;
}

/** Quotes the value and defuses text that a spreadsheet would run as a formula. */
function cell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function toCsv(accounts: Account[], { status, fakePercent }: Columns): string {
  const yesNo = (value: boolean) => (value ? 'Sim' : 'Não');
  const follows = { follows: 'Sim', not_following: 'Não', unknown: 'A confirmar' };
  const rows = accounts.map((account) => [
    account.username,
    account.fullName,
    yesNo(account.verified),
    yesNo(account.private),
    follows[status(account.id)],
    `${fakePercent(account.id)}%`,
    `https://www.instagram.com/${account.username}/`,
  ]);
  const header = ['Usuário', 'Nome', 'Verificado', 'Conta privada', 'Segue você', 'Chance de fake', 'Perfil'];
  // The BOM makes Excel read accents correctly.
  return '\uFEFF' + [header, ...rows].map((row) => row.map(cell).join(';')).join('\r\n');
}
