import type { Account } from './types';

interface Columns {
  followsYou: (id: string) => boolean;
  fakePercent: (id: string) => number;
}

/** Quotes the value and defuses text that a spreadsheet would run as a formula. */
function cell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function toCsv(accounts: Account[], { followsYou, fakePercent }: Columns): string {
  const yesNo = (value: boolean) => (value ? 'Sim' : 'Não');
  const rows = accounts.map((account) => [
    account.username,
    account.fullName,
    yesNo(account.verified),
    yesNo(account.private),
    yesNo(followsYou(account.id)),
    `${fakePercent(account.id)}%`,
    `https://www.instagram.com/${account.username}/`,
  ]);
  const header = ['Usuário', 'Nome', 'Verificado', 'Conta privada', 'Segue você', 'Chance de fake', 'Perfil'];
  // The BOM makes Excel read accents correctly.
  return '\uFEFF' + [header, ...rows].map((row) => row.map(cell).join(';')).join('\r\n');
}
