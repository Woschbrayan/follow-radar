import { useEffect, useRef, useState } from 'react';

interface Props {
  title: string;
  text: string;
  action: string;
  /** When set, the person has to type this to enable the action. */
  typed?: string;
  onConfirm: () => void;
  onClose: () => void;
}

export function ConfirmDialog({ title, text, action, typed, onConfirm, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [value, setValue] = useState('');

  useEffect(() => {
    const element = dialog.current!;
    if (!element.open) element.showModal();
  }, []);

  return (
    <dialog ref={dialog} onClose={onClose} aria-labelledby="confirm-title">
      <h2 id="confirm-title">{title}</h2>
      <p>{text}</p>
      {typed && (
        <label className="field">
          Digite {typed} para confirmar
          <input value={value} onChange={(event) => setValue(event.target.value)} autoComplete="off" />
        </label>
      )}
      <div className="dialog-actions">
        <button type="button" className="button ghost" onClick={() => dialog.current?.close()}>Cancelar</button>
        <button
          type="button"
          className="button danger"
          disabled={typed !== undefined && value.trim() !== typed}
          onClick={() => {
            onConfirm();
            dialog.current?.close();
          }}
        >
          {action}
        </button>
      </div>
    </dialog>
  );
}
