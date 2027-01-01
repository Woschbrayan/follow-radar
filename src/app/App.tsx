import { useEffect, useMemo, useState } from 'react';
import { toCsv } from '../core/csv';
import { report } from '../core/diagnostics';
import { estimateFake, SUSPICIOUS_FROM } from '../core/fake';
import { search } from '../core/lists';
import { isSort, nextSort, SORT_LABELS, sortAccounts, type Sort } from '../core/sort';
import type { Account } from '../core/types';
import { DAILY_LIMIT, MAX_INTERVAL_S, MIN_INTERVAL_S } from '../core/unfollow';
import { AccountTable } from './AccountTable';
import { Avatar } from './Avatar';
import { ConfirmDialog } from './ConfirmDialog';
import { DiagnosticsDialog } from './DiagnosticsDialog';
import { FakeDialog } from './FakeDialog';
import { Icon } from './icons';
import { ScanView } from './ScanView';
import { traces } from '../platform/chromeGateway';
import { isExtension } from '../platform/env';
import { toggleModal } from '../platform/host';
import { load, save } from '../platform/storage';
import { useAnalyzer, type Batch, type Checking, type Run } from './useAnalyzer';

type View = 'following' | 'non_followers' | 'followers' | 'lost' | 'fakes' | 'protected';

const EMPTY: Record<View, string> = {
  following: 'Você ainda não segue ninguém.',
  non_followers: 'Ninguém confirmado aqui até agora.',
  followers: 'Nenhum seguidor por aqui ainda.',
  lost: 'Ninguém deixou de seguir você entre as análises. Analise de novo em outro dia para comparar.',
  fakes: 'Nenhuma conta com chance alta de ser fake.',
  protected: 'Nenhuma conta protegida. Use o escudo na lista para proteger alguém da limpeza.',
};

const plural = (count: number) => `${count.toLocaleString('pt-BR')} ${count === 1 ? 'conta' : 'contas'}`;

export function App() {
  const analyzer = useAnalyzer();
  const { scan, lost, kept, run, progress, busy, notice, notFollowingBack, unconfirmed, checking, status } = analyzer;
  const [view, setView] = useState<View>('following');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<Sort>('default');
  const [diagnostics, setDiagnostics] = useState<string | null>(null);
  const [explained, setExplained] = useState<Account | null>(null);
  const [pending, setPending] = useState<{ batch: Batch; accounts: Account[] } | null>(null);

  const followers = useMemo(() => new Set(scan?.followers.map((account) => account.id)), [scan]);
  const following = useMemo(() => new Set(scan?.following.map((account) => account.id)), [scan]);
  const people = useMemo(
    () => new Map([...lost.map((entry) => entry.account), ...(scan?.followers ?? []), ...(scan?.following ?? [])].map((account) => [account.id, account])),
    [scan, lost],
  );
  const fakes = useMemo(
    () => new Map([...people.values()].map((account) => [account.id, estimateFake(account, analyzer.profiles[account.id])])),
    [people, analyzer.profiles],
  );
  const noticedAt = useMemo(() => new Map(lost.map((entry) => [entry.account.id, entry.noticedAt])), [lost]);

  useEffect(() => {
    void load('sort').then((saved) => isSort(saved) && setSort(saved));
  }, []);

  const changeSort = (next: Sort) => {
    setSort(next);
    void save('sort', next);
  };

  useEffect(() => {
    if (!isExtension || pending || explained || diagnostics) return;
    const close = (event: KeyboardEvent) => event.key === 'Escape' && void toggleModal();
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [pending, explained, diagnostics]);

  if (!analyzer.ready) return null;

  const lists: Record<View, Account[]> = {
    following: scan?.following ?? [],
    non_followers: notFollowingBack,
    followers: scan?.followers ?? [],
    lost: lost.map((entry) => entry.account),
    fakes: [...people.values()]
      .filter((account) => (followers.has(account.id) || following.has(account.id)) && fakes.get(account.id)!.percent >= SUSPICIOUS_FROM)
      .sort((a, b) => fakes.get(b.id)!.percent - fakes.get(a.id)!.percent),
    protected: (scan?.following ?? []).filter((account) => kept.has(account.id)),
  };
  const facts = { status, fakePercent: (id: string) => fakes.get(id)!.percent };
  const shown = sortAccounts(search(lists[view], query), sort, facts);
  const fakeFollowers = lists.fakes.filter((account) => followers.has(account.id)).length;
  const fakeShare = followers.size ? Math.round((fakeFollowers / followers.size) * 100) : 0;
  const removable = (accounts: Account[]) => accounts.filter((account) => !kept.has(account.id));

  const showDiagnostics = () =>
    setDiagnostics(
      report(
        {
          versão: isExtension ? chrome.runtime.getManifest().version : 'demo',
          'total de seguidores no perfil': scan?.viewer.followerCount ?? null,
          'seguidores lidos': scan?.followers.length ?? 0,
          'total de seguindo no perfil': scan?.viewer.followingCount ?? null,
          'seguindo lidos': scan?.following.length ?? 0,
          'não seguem, confirmados': notFollowingBack.length,
          'sem resposta': unconfirmed.length,
          aviso: notice?.text ?? 'nenhum',
        },
        traces,
      ),
    );

  const exportCsv = () => {
    const url = URL.createObjectURL(new Blob([toCsv(shown, facts)], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `follow-radar-${view.replace('_', '-')}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const tabs: [View, string][] = [
    ['following', 'Seguindo'],
    ['non_followers', 'Não seguem você'],
    ['followers', 'Seguidores'],
    ['lost', 'Deixaram de seguir'],
    ['fakes', 'Possíveis fakes'],
    ['protected', 'Protegidos'],
  ];

  return (
    <>
      <header className="topbar">
        <div className="brand">
          <img src="icons/wosch.png" alt="" />
          <span><b>Follow</b> Radar</span>
          <small>por Wosch Software</small>
        </div>
        <div className="viewer">
          {scan?.viewer.username && (
            <>
              <Avatar url={scan.viewer.avatar} name={scan.viewer.username} />
              <span>@{scan.viewer.username}</span>
            </>
          )}
          {isExtension && (
            <button type="button" className="icon-button" aria-label="Fechar Follow Radar" title={busy ? 'Fechar. O trabalho continua nesta página' : 'Fechar'} onClick={toggleModal}>
              <Icon name="close" />
            </button>
          )}
        </div>
      </header>

      <main>
        {notice && (
          <div className={`notice ${notice.tone}`} role={notice.tone === 'error' ? 'alert' : 'status'}>
            <span>{notice.text}</span>
            <button type="button" className="icon-button plain" aria-label="Fechar aviso" onClick={analyzer.dismissNotice}><Icon name="close" /></button>
          </div>
        )}

        {progress ? (
          <ScanView progress={progress} onStop={analyzer.stop} />
        ) : !scan ? (
          <section className="welcome card">
            <h1>Descubra quem não segue você de volta</h1>
            <p>A análise usa a conta que está aberta nesta página. Suas listas ficam salvas só neste computador.</p>
            <button type="button" className="button primary large" onClick={analyzer.analyze}>
              <Icon name="search" /> {analyzer.canResume ? 'Continuar análise' : 'Analisar meu Instagram'}
            </button>
          </section>
        ) : (
          <>
            <section className="toolbar card">
              <button type="button" className="button danger" disabled={busy || removable(notFollowingBack).length === 0} onClick={() => setPending({ batch: 'non_followers', accounts: removable(notFollowingBack) })}>
                <Icon name="userMinus" /> Deixar de seguir quem não me segue
              </button>
              <button type="button" className="button ghost" disabled={busy || removable(scan.following).length === 0} onClick={() => setPending({ batch: 'everyone', accounts: removable(scan.following) })}>
                <Icon name="users" /> Deixar de seguir todos
              </button>
              <IntervalField value={analyzer.interval} disabled={busy} onChange={analyzer.changeInterval} />
              <span className="spacer" />
              <button type="button" className="button ghost" disabled={shown.length === 0} onClick={exportCsv}><Icon name="download" /> Exportar</button>
              <button type="button" className="button primary" disabled={busy} onClick={analyzer.analyze}>
                <Icon name="refresh" /> {analyzer.canResume ? 'Continuar análise' : 'Analisar de novo'}
              </button>
            </section>

            {run && <RunProgress run={run} usedToday={analyzer.usedToday} onStop={analyzer.stop} />}

            {checking ? (
              <CheckProgress checking={checking} onStop={analyzer.stop} />
            ) : (
              unconfirmed.length > 0 && !run && (
                <div className="notice warning" role="status">
                  <span>{plural(unconfirmed.length)} sem resposta do Instagram. Tente de novo ou abra o diagnóstico no fim da página.</span>
                  <button type="button" className="button ghost push" disabled={busy} onClick={analyzer.check}>Tentar de novo</button>
                </div>
              )
            )}

            <section className="stats">
              <Stat label="Seguidores" value={scan.followers.length} />
              <Stat label="Seguindo" value={scan.following.length} />
              <Stat label="Não seguem você" value={notFollowingBack.length} tone="danger" note={unconfirmed.length > 0 ? `${unconfirmed.length.toLocaleString('pt-BR')} a confirmar` : 'Todos confirmados'} />
              <Stat label="Deixaram de seguir" value={lost.length} />
              <Stat label="Possíveis fakes" value={lists.fakes.length} note={`${fakeShare}% dos seus seguidores`} />
            </section>

            {!scan.complete && scan.viewer.followerCount !== null && (
              <div className="notice warning" role="status">
                O Instagram entregou {scan.followers.length.toLocaleString('pt-BR')} dos seus {scan.viewer.followerCount.toLocaleString('pt-BR')} seguidores. A aba Seguidores pode estar sem algumas pessoas.
              </div>
            )}

            <section className="card list">
              <div className="list-head">
                <nav className="tabs" aria-label="Listas">
                  {tabs.map(([id, label]) => (
                    <button key={id} type="button" className={view === id ? 'active' : ''} aria-pressed={view === id} onClick={() => setView(id)}>
                      {label} <span>{lists[id].length.toLocaleString('pt-BR')}</span>
                    </button>
                  ))}
                </nav>
                <span className="count muted">{plural(shown.length)}</span>
                <label className="order">
                  <Icon name="sort" />
                  <span>Ordenar por</span>
                  <select value={sort} onChange={(event) => isSort(event.target.value) && changeSort(event.target.value)}>
                    {Object.entries(SORT_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </label>
                <label className="search">
                  <Icon name="search" />
                  <input type="search" placeholder="Buscar conta" aria-label="Buscar por usuário ou nome" value={query} onChange={(event) => setQuery(event.target.value)} />
                </label>
              </div>
              <AccountTable
                key={`${view}|${query}|${sort}`}
                accounts={shown}
                status={status}
                following={following}
                kept={kept}
                fakes={fakes}
                sort={sort}
                onSort={(column) => changeSort(nextSort(sort, column))}
                onExplain={setExplained}
                noticedAt={view === 'lost' ? noticedAt : null}
                busy={busy}
                empty={query ? 'Nenhuma conta encontrada nessa busca.' : EMPTY[view]}
                onToggleKept={analyzer.toggleKept}
                onUnfollow={(account) => setPending({ batch: 'single', accounts: [account] })}
              />
            </section>
            <p className="footnote">Última análise em {new Date(scan.finishedAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}. Follow Radar não tem vínculo com o Instagram ou a Meta.</p>
          </>
        )}
        {!progress && <button type="button" className="link" onClick={showDiagnostics}>Algo errado? Abrir diagnóstico</button>}
      </main>

      {diagnostics !== null && <DiagnosticsDialog text={diagnostics} onClose={() => setDiagnostics(null)} />}

      {explained && (
        <FakeDialog
          account={explained}
          details={analyzer.profiles[explained.id]}
          busy={busy}
          onCheck={analyzer.checkProfile}
          onClose={() => setExplained(null)}
        />
      )}

      {pending && (
        <ConfirmDialog
          {...describe(pending, analyzer.interval)}
          onConfirm={() => void analyzer.unfollow(pending.batch, pending.accounts)}
          onClose={() => setPending(null)}
        />
      )}
    </>
  );
}

function describe({ batch, accounts }: { batch: Batch; accounts: Account[] }, interval: number) {
  if (batch === 'single') {
    const name = accounts[0]!.username;
    return { title: `Deixar de seguir @${name}?`, text: 'Se a conta for privada, você precisará pedir para seguir de novo.', action: 'Deixar de seguir' };
  }
  const pace = `Uma conta a cada ${interval} segundos, até ${DAILY_LIMIT} por dia. Contas protegidas ficam de fora. Mantenha esta página do Instagram aberta. O Instagram pode limitar contas que fazem muitas ações seguidas.`;
  return batch === 'non_followers'
    ? { title: `Deixar de seguir ${plural(accounts.length)}?`, text: `Só quem o Instagram confirmou que não segue você, conferido de novo antes de cada ação. ${pace}`, action: 'Começar' }
    : { title: `Deixar de seguir todas as ${plural(accounts.length)}?`, text: `Isso inclui quem segue você. ${pace}`, action: 'Deixar de seguir todos', typed: String(accounts.length) };
}

function Stat({ label, value, tone, note }: { label: string; value: number; note?: string; tone?: 'danger' }) {
  return (
    <div className="stat card">
      <span>{label}</span>
      <strong className={tone}>{value.toLocaleString('pt-BR')}</strong>
      {note && <small className="muted">{note}</small>}
    </div>
  );
}

function IntervalField({ value, disabled, onChange }: { value: number; disabled: boolean; onChange: (seconds: number) => number }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  return (
    <label className="interval" title={`Tempo entre uma ação e outra (mínimo ${MIN_INTERVAL_S})`}>
      <Icon name="clock" />
      <input
        type="number"
        aria-label="Segundos entre uma ação e outra"
        min={MIN_INTERVAL_S}
        max={MAX_INTERVAL_S}
        value={text}
        disabled={disabled}
        onChange={(event) => setText(event.target.value)}
        onBlur={() => setText(String(onChange(text === '' ? value : Number(text))))}
      />
      segundos
    </label>
  );
}

function CheckProgress({ checking, onStop }: { checking: Checking; onStop: () => void }) {
  const { total, done, waitingUntil } = checking;
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const waiting = waitingUntil === null ? 0 : Math.max(0, Math.ceil((waitingUntil - now) / 1000));
  return (
    <section className="run checking card" role="status">
      <div>
        <strong>Conferindo no Instagram, pessoa por pessoa</strong>
        <span>{waiting > 0 ? `O Instagram pediu uma pausa. Continuo em ${waiting} s` : `${done.toLocaleString('pt-BR')} de ${total.toLocaleString('pt-BR')}`}</span>
      </div>
      <button type="button" className="button ghost" onClick={onStop}><Icon name="stop" /> Parar</button>
      <div className="track"><i style={{ width: `${(done / total) * 100}%` }} /></div>
    </section>
  );
}

function RunProgress({ run, usedToday, onStop }: { run: Run; usedToday: number; onStop: () => void }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, []);
  const seconds = run.nextAt ? Math.max(0, Math.ceil((run.nextAt - now) / 1000)) : 0;
  return (
    <section className="run card">
      <div>
        <strong>{run.done} de {run.total}</strong>
        <span>{seconds > 0 ? `Próxima em ${seconds} s` : 'Conferindo no Instagram…'}</span>
        <span className="muted">{usedToday} de {DAILY_LIMIT} hoje</span>
      </div>
      <button type="button" className="button ghost" onClick={onStop}><Icon name="stop" /> Parar</button>
    </section>
  );
}
