export type IgErrorKind = 'login' | 'rate_limit' | 'challenge' | 'account_changed' | 'network' | 'unexpected';

const MESSAGES: Record<IgErrorKind, string> = {
  login: 'Entre na sua conta do Instagram nesta página e tente de novo.',
  rate_limit: 'O Instagram recusou por excesso de pedidos. Espere um pouco antes de tentar de novo.',
  challenge: 'O Instagram pediu uma verificação. Feche esta janela, resolva no Instagram e tente de novo.',
  account_changed: 'A conta conectada no Instagram mudou. Analise de novo antes de continuar.',
  network: 'Não consegui falar com o Instagram. Confira a internet, recarregue a página e tente de novo.',
  unexpected: 'O Instagram respondeu de um jeito inesperado. Tente de novo mais tarde.',
};

export class IgError extends Error {
  /** `detail` names the refused step and status, so a screenshot is enough to diagnose it. */
  constructor(readonly kind: IgErrorKind, detail = '') {
    super(detail ? `${MESSAGES[kind]} (${detail})` : MESSAGES[kind]);
    this.name = 'IgError';
  }
}

export function isAbort(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

export function messageOf(error: unknown): string {
  return error instanceof IgError ? error.message : MESSAGES.unexpected;
}
