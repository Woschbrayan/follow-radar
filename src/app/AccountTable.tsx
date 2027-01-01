import { useEffect, useRef, useState } from 'react';
import type { FollowStatus } from '../core/check';
import type { FakeEstimate } from '../core/fake';
import type { Sort, SortColumn } from '../core/sort';
import type { Account } from '../core/types';
import { Avatar } from './Avatar';
import { Icon } from './icons';

const STEP = 100;

interface Props {
  accounts: Account[];
  status: (id: string) => FollowStatus;
  following: ReadonlySet<string>;
  kept: ReadonlySet<string>;
  fakes: ReadonlyMap<string, FakeEstimate>;
  sort: Sort;
  onSort: (column: SortColumn) => void;
  noticedAt: ReadonlyMap<string, number> | null;
  busy: boolean;
  empty: string;
  onExplain: (account: Account) => void;
  onToggleKept: (id: string) => void;
  onUnfollow: (account: Account) => void;
}

/** Mount with a new `key` when the list changes, so it starts again from the first rows. */
export function AccountTable({ accounts, status, following, kept, fakes, sort, onSort, noticedAt, busy, empty, onExplain, onToggleKept, onUnfollow }: Props) {
  const [visible, setVisible] = useState(STEP);
  const end = useRef<HTMLDivElement>(null);
  const hasMore = visible < accounts.length;

  useEffect(() => {
    if (!hasMore || !end.current) return;
    const observer = new IntersectionObserver(([entry]) => entry?.isIntersecting && setVisible((count) => count + STEP), { rootMargin: '600px' });
    observer.observe(end.current);
    return () => observer.disconnect();
  }, [hasMore, visible]);

  if (accounts.length === 0) return <p className="empty">{empty}</p>;

  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th className="col-index">#</th>
            <SortHeader column="username" label="Perfil" sort={sort} onSort={onSort} />
            <SortHeader column="name" label="Nome" sort={sort} onSort={onSort} className="col-name" />
            {noticedAt ? <th>Percebido em</th> : <SortHeader column="follows" label="Segue você" sort={sort} onSort={onSort} />}
            <SortHeader column="fake" label="Chance de fake" sort={sort} onSort={onSort} />
            <th className="col-actions">Ação</th>
          </tr>
        </thead>
        <tbody>
          {accounts.slice(0, visible).map((account, index) => {
            const isKept = kept.has(account.id);
            const fake = fakes.get(account.id);
            const noticed = noticedAt?.get(account.id);
            return (
              <tr key={account.id}>
                <td className="col-index">{index + 1}</td>
                <td>
                  <a className="profile" href={`https://www.instagram.com/${encodeURIComponent(account.username)}/`} target="_blank" rel="noreferrer">
                    <Avatar url={account.avatar} name={account.username} />
                    <span>@{account.username}</span>
                    {account.verified && <span className="tag">Verificado</span>}
                    {account.private && <span className="muted" title="Conta privada"><Icon name="lock" /></span>}
                  </a>
                </td>
                <td className="col-name">{account.fullName}</td>
                <td>
                  {noticed ? (
                    new Date(noticed).toLocaleDateString('pt-BR')
                  ) : (
                    <StatusBadge status={status(account.id)} busy={busy} />
                  )}
                </td>
                <td>
                  {fake && (
                    <button type="button" className={`fake ${fake.level}`} title="Ver os motivos" aria-label={`${fake.percent}% de chance de @${account.username} ser fake. Ver os motivos`} onClick={() => onExplain(account)}>
                      <span className="track"><i style={{ width: `${fake.percent}%` }} /></span>{fake.percent}%
                    </button>
                  )}
                </td>
                <td className="col-actions">
                  {following.has(account.id) ? (
                    <span className="actions">
                      <button
                        type="button"
                        className={`icon-button ${isKept ? 'on' : ''}`}
                        aria-pressed={isKept}
                        aria-label={`Proteger @${account.username}`}
                        title={isKept ? 'Protegido: nunca entra na limpeza' : 'Proteger da limpeza'}
                        onClick={() => onToggleKept(account.id)}
                      >
                        <Icon name="shield" filled={isKept} />
                      </button>
                      <button type="button" className="button danger small" disabled={busy || isKept} onClick={() => onUnfollow(account)}>
                        Deixar de seguir
                      </button>
                    </span>
                  ) : (
                    <span className="muted">Você não segue</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {hasMore && <div ref={end} className="more">Carregando mais contas…</div>}
    </div>
  );
}

interface SortHeaderProps {
  column: SortColumn;
  label: string;
  sort: Sort;
  onSort: (column: SortColumn) => void;
  className?: string;
}

function SortHeader({ column, label, sort, onSort, className }: SortHeaderProps) {
  const direction = sort === `${column}:asc` ? 'ascending' : sort === `${column}:desc` ? 'descending' : 'none';
  return (
    <th className={className} aria-sort={direction}>
      <button type="button" className={`sort ${direction === 'none' ? '' : 'active'}`} title={`Ordenar por ${label.toLowerCase()}`} onClick={() => onSort(column)}>
        {label}
        <Icon name={direction === 'none' ? 'sort' : direction === 'ascending' ? 'up' : 'down'} />
      </button>
    </th>
  );
}

function StatusBadge({ status, busy }: { status: FollowStatus; busy: boolean }) {
  if (status === 'follows') return <span className="badge yes">Segue você</span>;
  if (status === 'not_following') return <span className="badge no">Não segue você</span>;
  return <span className="badge unknown" title="Não apareceu na lista de seguidores, mas o Instagram ainda não confirmou">{busy ? 'Conferindo' : 'Sem resposta'}</span>;
}
