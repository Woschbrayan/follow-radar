import { useEffect, useRef, useState } from 'react';

export function DiagnosticsDialog({ text, onClose }: { text: string; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const element = dialog.current!;
    if (!element.open) element.showModal();
  }, []);

  const copy = async () => {
    field.current?.select();
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      // The text stays selected, so Cmd+C still works.
    }
  };

  return (
    <dialog ref={dialog} onClose={onClose} aria-labelledby="diagnostics-title">
      <h2 id="diagnostics-title">Diagnóstico</h2>
      <p>Só números e respostas técnicas do Instagram. Não inclui nomes, usuários nem senhas.</p>
      <textarea ref={field} className="diagnostics" readOnly value={text} aria-label="Diagnóstico" />
      <div className="dialog-actions">
        <button type="button" className="button ghost" onClick={() => dialog.current?.close()}>Fechar</button>
        <button type="button" className="button primary" onClick={copy}>{copied ? 'Copiado' : 'Copiar'}</button>
      </div>
    </dialog>
  );
}
