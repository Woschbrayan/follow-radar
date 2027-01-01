import { useEffect, useMemo, useRef, useState } from 'react';
import type { Checkpoint, ListProgress } from '../core/scan';
import type { Account } from '../core/types';
import { Avatar } from './Avatar';
import { Icon } from './icons';

/** Where each recent account lights up on the radar, as [left, top] percentages. */
const SPOTS: readonly [number, number][] = [[70, 22], [84, 52], [66, 80], [32, 84], [13, 56], [24, 24], [50, 9], [49, 90]];

const format = (value: number) => value.toLocaleString('pt-BR');

/** Moves towards the target number instead of jumping at every page. */
function useCountUp(target: number): number {
  const [value, setValue] = useState(target);
  const current = useRef(target);
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      current.current = target;
      setValue(target);
      return;
    }
    const from = current.current;
    const start = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      const progress = Math.min(1, Math.max(0, (now - start) / 900));
      current.current = Math.round(from + (target - from) * (1 - (1 - progress) ** 3));
      setValue(current.current);
      if (progress < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [target]);
  return value;
}

/** Keeps every account on its spot until a newer one takes it. */
function useBlips(progress: Checkpoint): (Account | undefined)[] {
  const [blips, setBlips] = useState<(Account | undefined)[]>([]);
  const next = useRef(0);
  const latest = useRef<Account[]>([]);
  latest.current = [...progress.followers.accounts.slice(-12), ...progress.following.accounts.slice(-12)];
  useEffect(() => {
    const add = () => {
      const pool = latest.current;
      if (pool.length === 0) return;
      setBlips((shown) => {
        const visible = new Set(shown.map((account) => account?.id));
        const options = pool.filter((account) => !visible.has(account.id));
        const pick = options[Math.floor(Math.random() * options.length)];
        if (!pick) return shown;
        const copy = [...shown];
        copy[next.current % SPOTS.length] = pick;
        return copy;
      });
      next.current += 1;
    };
    const id = setInterval(add, 450);
    return () => clearInterval(id);
  }, []);
  return blips;
}

export function ScanView({ progress, onStop }: { progress: Checkpoint; onStop: () => void }) {
  const { viewer, followers, following, waitingUntil } = progress;
  const blips = useBlips(progress);
  const total = useCountUp(followers.accounts.length + following.accounts.length);
  const [now, setNow] = useState(Date.now());
  const startedAt = useRef(Date.now());

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const elapsed = Math.max(0, Math.floor((now - startedAt.current) / 1000));
  const waiting = waitingUntil === null ? 0 : Math.max(0, Math.ceil((waitingUntil - now) / 1000));
  const status =
    waiting > 0
      ? `O Instagram pediu uma pausa. Continuo sozinho em ${waiting} s.`
      : total === 0
        ? 'Conectando com o Instagram'
        : followers.done && following.done
          ? 'Conferindo quem segue você'
          : followers.pass > 1 || following.pass > 1
            ? 'Conferindo se ficou alguém de fora'
            : 'Lendo suas listas';

  return (
    <section className={`scan card ${waiting > 0 ? 'paused' : ''}`} aria-busy="true">
      <div className="radar" aria-hidden="true">
        <i className="ring r1" />
        <i className="ring r2" />
        <i className="ring r3" />
        <i className="sweep" />
        {blips.map((account, index) => {
          const spot = SPOTS[index];
          return account && spot ? (
            <span key={`${index}-${account.id}`} className="blip" style={{ left: `${spot[0]}%`, top: `${spot[1]}%` }}>
              <Avatar url={account.avatar} name={account.username} />
            </span>
          ) : null;
        })}
        <div className="core">
          <strong>{format(total)}</strong>
          <span>contas lidas</span>
        </div>
      </div>

      <div className="scan-info">
        <h1>{viewer.username ? `Analisando @${viewer.username}` : 'Analisando sua conta'}</h1>
        <p className="scan-status" role="status"><i className="pulse" />{status}</p>
        <ListBar label="Seguidores" list={followers} total={viewer.followerCount} />
        <ListBar label="Seguindo" list={following} total={viewer.followingCount} />
        <div className="scan-foot">
          <button type="button" className="button ghost" onClick={onStop}><Icon name="stop" /> Parar</button>
          <span className="muted">{Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, '0')}</span>
        </div>
        <p className="muted hint">Pode fechar esta janela. Só mantenha a página do Instagram aberta.</p>
      </div>

      <Unmatched progress={progress} />
    </section>
  );
}

const MAX_FACES = 14;

/**
 * Accounts the person follows that have not shown up among the followers. The list shrinks while followers
 * are read, so until that ends it only says who might not follow back.
 */
function Unmatched({ progress }: { progress: Checkpoint }) {
  const followers = progress.followers.accounts;
  const following = progress.following.accounts;
  const unmatched = useMemo(() => {
    const known = new Set(followers.map((account) => account.id));
    return following.filter((account) => !account.followsViewer && !known.has(account.id));
  }, [followers, following]);
  const count = useCountUp(unmatched.length);
  const certain = progress.followers.done && progress.following.done;
  if (following.length === 0) return null;
  return (
    <div className="unmatched">
      <div>
        <strong>{format(count)}</strong>
        <span>
          <b>{certain ? 'Não seguem você' : 'Podem não seguir você'}</b>
          <small>{certain ? 'Você segue, mas não recebe de volta' : 'Cada pessoa sai daqui quando aparece nos seus seguidores'}</small>
        </span>
      </div>
      <ul>
        {unmatched.slice(0, MAX_FACES).map((account) => (
          <li key={account.id}>
            <Avatar url={account.avatar} name={account.username} />
            <span>@{account.username}</span>
          </li>
        ))}
        {unmatched.length > MAX_FACES && <li className="rest"><span className="avatar">+{format(unmatched.length - MAX_FACES)}</span></li>}
      </ul>
    </div>
  );
}

function ListBar({ label, list, total }: { label: string; list: ListProgress; total: number | null }) {
  const value = useCountUp(list.accounts.length);
  // Without the profile total there is no honest percentage, so the bar only shows movement.
  const percent = list.done ? 100 : total ? Math.min(99, (list.accounts.length / total) * 100) : null;
  return (
    <div className={`bar ${list.done ? 'done' : ''}`}>
      <div>
        <span>{label}</span>
        <span>
          {format(value)}{total !== null && <small> de {format(total)}</small>}
          {list.done && <Icon name="check" />}
        </span>
      </div>
      <div
        className={`track ${percent === null ? 'indeterminate' : ''}`}
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent === null ? undefined : Math.round(percent)}
      >
        <i style={percent === null ? undefined : { width: `${percent}%` }} />
      </div>
    </div>
  );
}
