export type IgErrorKind = 'login' | 'rate_limit' | 'challenge' | 'account_changed' | 'network' | 'unexpected';

const MESSAGES: Record<IgErrorKind, string> = {
  login: 'Entre na sua conta em instagram.com neste navegador e tente de novo.',
  rate_limit: 'O Instagram pediu para ir mais devagar. Espere algumas horas antes de continuar.',
  challenge: 'O Instagram pediu uma verificação. Abra o Instagram, resolva e volte aqui.',
  account_changed: 'A conta conectada no Instagram mudou. Analise de novo antes de continuar.',
  network: 'Não consegui falar com o Instagram. Confira a internet e tente de novo.',
  unexpected: 'O Instagram respondeu de um jeito inesperado. Tente de novo mais tarde.',
};

export class IgError extends Error {
  constructor(readonly kind: IgErrorKind) {
    super(MESSAGES[kind]);
    this.name = 'IgError';
  }
}

export function isAbort(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

export function messageOf(error: unknown): string {
  return error instanceof IgError ? error.message : MESSAGES.unexpected;
}
