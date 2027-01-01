import { useEffect, useRef, useState } from 'react';
import { messageOf } from '../core/errors';
import { estimateFake } from '../core/fake';
import type { Account, ProfileDetails } from '../core/types';
import { Avatar } from './Avatar';
import { Icon } from './icons';

interface Props {
  account: Account;
  details: ProfileDetails | undefined;
  busy: boolean;
  onCheck: (account: Account) => Promise<void>;
  onClose: () => void;
}

const LEVEL = { low: 'Chance baixa', medium: 'Chance média', high: 'Chance alta' } as const;

export function FakeDialog({ account, details, busy, onCheck, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState('');
  const { percent, level, reasons } = estimateFake(account, details);

  useEffect(() => {
    const element = dialog.current!;
    if (!element.open) element.showModal();
  }, []);

  const check = async () => {
    setChecking(true);
    setError('');
    try {
      await onCheck(account);
    } catch (reason) {
      setError(messageOf(reason));
    } finally {
      setChecking(false);
    }
  };

  return (
    <dialog ref={dialog} onClose={onClose} aria-labelledby="fake-title">
      <div className="fake-head">
        <Avatar url={account.avatar} name={account.username} />
        <h2 id="fake-title">@{account.username}</h2>
      </div>
      <div className={`gauge ${level}`}>
        <strong>{percent}%</strong>
        <span>{LEVEL[level]} de ser fake</span>
        <div className="track"><i style={{ width: `${percent}%` }} /></div>
      </div>
      {reasons.length > 0 ? (
        <ul className="reasons">
          {reasons.map((reason) => (
            <li key={reason.text} className={reason.suspicious ? 'bad' : 'good'}>
              <Icon name={reason.suspicious ? 'alert' : 'check'} />{reason.text}
            </li>
          ))}
        </ul>
      ) : (
        <p>Nenhum sinal suspeito no que a lista mostra.</p>
      )}
      <p className="fake-note">
        {details
          ? 'Estimativa por sinais do perfil. Não é prova de que a conta é falsa.'
          : 'Estimativa só com nome, usuário e foto. Verifique o perfil para incluir publicações, seguidores e biografia.'}
      </p>
      {error && <p className="fake-error" role="alert">{error}</p>}
      <div className="dialog-actions">
        <button type="button" className="button ghost" onClick={() => dialog.current?.close()}>Fechar</button>
        {!details && (
          <button type="button" className="button primary" disabled={busy || checking} onClick={check}>
            <Icon name="search" /> {checking ? 'Verificando…' : 'Verificar perfil'}
          </button>
        )}
      </div>
    </dialog>
  );
}
