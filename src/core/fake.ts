import type { Account, ProfileDetails } from './types';

export interface FakeEstimate {
  /** 1 to 95. A weighted sum of signals, not a measured probability. */
  percent: number;
  level: 'low' | 'medium' | 'high';
  reasons: { text: string; suspicious: boolean }[];
}

export const SUSPICIOUS_FROM = 50;

/** File name of the grey silhouette Instagram shows for accounts without a photo. */
const DEFAULT_PHOTO = '44884218_345707102882519_2446069589734326272_n';

const BASE = 8;

function looksGenerated(username: string): boolean {
  const letters = username.toLowerCase().replace(/[^a-z]/g, '');
  const digitRuns = username.match(/\d+/g)?.length ?? 0;
  return /[bcdfghjklmnpqrstvwxz]{6,}/.test(letters) || digitRuns >= 3;
}

export function estimateFake(account: Account, details?: ProfileDetails): FakeEstimate {
  if (account.verified) return { percent: 1, level: 'low', reasons: [{ text: 'Conta verificada pelo Instagram', suspicious: false }] };

  let score = BASE;
  const reasons: FakeEstimate['reasons'] = [];
  const add = (points: number, text: string) => {
    score += points;
    reasons.push({ text, suspicious: points > 0 });
  };

  if (!account.avatar || account.noPhoto || account.avatar.includes(DEFAULT_PHOTO)) add(32, 'Sem foto de perfil');
  const digits = account.username.replace(/\D/g, '').length;
  // Four digits are often a birth year, so they weigh less.
  if (digits >= 5) add(22, 'Muitos números no nome de usuário');
  else if (digits === 4) add(8, 'Quatro números no nome de usuário');
  if (looksGenerated(account.username)) add(16, 'Nome de usuário parece gerado');
  if (!account.fullName.trim()) add(10, 'Sem nome preenchido');

  if (details) {
    const { posts, followers, following } = details;
    if (posts === 0) add(22, 'Nenhuma publicação');
    else if (posts < 4) add(8, 'Pouquíssimas publicações');
    else if (posts >= 12) add(-14, `${posts.toLocaleString('pt-BR')} publicações`);
    if (following >= 300 && followers < following * 0.1) add(26, 'Segue muita gente e quase ninguém segue de volta');
    else if (followers >= 100 && followers >= following * 0.5) add(-12, 'Seguidores e seguindo equilibrados');
    if (!details.hasBio) add(5, 'Sem biografia');
  }

  const percent = Math.min(95, Math.max(2, score));
  return { percent, level: percent >= SUSPICIOUS_FROM ? 'high' : percent >= 30 ? 'medium' : 'low', reasons };
}
