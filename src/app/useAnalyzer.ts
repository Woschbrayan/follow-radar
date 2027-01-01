import { useCallback, useEffect, useRef, useState } from 'react';
import { isAbort, messageOf } from '../core/errors';
import { nonFollowers, updateLost } from '../core/lists';
import { emptyCheckpoint, runScan, type Checkpoint } from '../core/scan';
import type { Account, LostFollower, ProfileDetails, Scan } from '../core/types';
import { DAILY_LIMIT, DEFAULT_INTERVAL_S, clampInterval, runUnfollow, type Outcome } from '../core/unfollow';
import { chromeGateway } from '../platform/chromeGateway';
import { demoGateway } from '../platform/demoGateway';
import { isExtension } from '../platform/env';
import { showWorking } from '../platform/host';
import { exclusively } from '../platform/lock';
import { countUnfollow, load, save, unfollowedToday } from '../platform/storage';
import { sleep } from '../platform/timer';

const gateway = isExtension ? chromeGateway : demoGateway;

export type Batch = 'non_followers' | 'everyone' | 'single';
export type Notice = { tone: 'info' | 'error'; text: string };

export interface Run {
  batch: Batch;
  total: number;
  done: number;
  unfollowed: number;
  nextAt: number | null;
}

const OUTCOME: Record<Outcome, (username: string) => string> = {
  unfollowed: (name) => `Você deixou de seguir @${name}.`,
  follows_you: (name) => `@${name} segue você, então foi mantido.`,
  not_following: (name) => `Você já não seguia @${name}.`,
};

export function useAnalyzer() {
  const [ready, setReady] = useState(false);
  const [scan, setScan] = useState<Scan | null>(null);
  const [lost, setLost] = useState<LostFollower[]>([]);
  const [kept, setKept] = useState<ReadonlySet<string>>(new Set());
  const [profiles, setProfiles] = useState<Record<string, ProfileDetails>>({});
  const [interval, setIntervalSeconds] = useState(DEFAULT_INTERVAL_S);
  const [usedToday, setUsedToday] = useState(0);
  const [progress, setProgress] = useState<Checkpoint | null>(null);
  const [run, setRun] = useState<Run | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [canResume, setCanResume] = useState(false);

  // Long-running work reads these instead of the values captured when it started.
  const scanRef = useRef<Scan | null>(null);
  const keptRef = useRef(kept);
  const checkpoint = useRef<Checkpoint | null>(null);
  const control = useRef<AbortController | null>(null);

  const showScan = useCallback((next: Scan | null) => {
    scanRef.current = next;
    setScan(next);
  }, []);

  const showKept = useCallback((next: ReadonlySet<string>) => {
    keptRef.current = next;
    setKept(next);
  }, []);

  useEffect(() => {
    void (async () => {
      const [viewerId, savedInterval] = await Promise.all([load('lastViewer'), load('interval')]);
      if (savedInterval) setIntervalSeconds(clampInterval(savedInterval));
      if (viewerId) {
        const [savedScan, savedLost, savedKept, savedProfiles, used] = await Promise.all([
          load(`scan:${viewerId}`),
          load(`lost:${viewerId}`),
          load(`protected:${viewerId}`),
          load(`profiles:${viewerId}`),
          unfollowedToday(viewerId),
        ]);
        showScan(savedScan);
        setLost(savedLost ?? []);
        showKept(new Set(savedKept ?? []));
        setProfiles(savedProfiles ?? {});
        setUsedToday(used);
      }
      setReady(true);
    })();
  }, [showKept, showScan]);

  const busy = progress !== null || run !== null;

  // The modal can be closed while work goes on, so the toolbar icon shows it is still running.
  useEffect(() => {
    if (isExtension) void showWorking(busy);
  }, [busy]);

  useEffect(() => {
    if (!busy) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [busy]);

  const startScan = useCallback(async () => {
    if (control.current) return;
    const controller = (control.current = new AbortController());
    setNotice(null);
    setProgress(
      checkpoint.current ?? emptyCheckpoint({ id: '', username: '', avatar: '', followerCount: null, followingCount: null }),
    );
    try {
      const result = await runScan({
        gateway,
        sleep,
        signal: controller.signal,
        resume: checkpoint.current,
        previousFollowers: async (id) => (await load(`scan:${id}`))?.followers ?? [],
        onProgress: (state) => {
          checkpoint.current = state;
          setProgress(state);
        },
      });
      checkpoint.current = null;
      const id = result.viewer.id;
      const [previous, previousLost, savedKept, savedProfiles, used] = await Promise.all([
        load(`scan:${id}`),
        load(`lost:${id}`),
        load(`protected:${id}`),
        load(`profiles:${id}`),
        unfollowedToday(id),
      ]);
      const nextLost = updateLost(previousLost ?? [], previous, result);
      await save(`lost:${id}`, nextLost);
      await save(`scan:${id}`, result);
      await save('lastViewer', id);
      showScan(result);
      setLost(nextLost);
      showKept(new Set(savedKept ?? []));
      setProfiles(savedProfiles ?? {});
      setUsedToday(used);
    } catch (error) {
      if (!isAbort(error)) console.error(error);
      setNotice(
        isAbort(error) ? { tone: 'info', text: 'Análise pausada. Continue quando quiser, sem recarregar a página.' } : { tone: 'error', text: messageOf(error) },
      );
    } finally {
      control.current = null;
      setProgress(null);
      setCanResume((checkpoint.current?.followers.accounts.length ?? 0) > 0);
    }
  }, [showKept, showScan]);

  const startUnfollow = useCallback(
    async (batch: Batch, accounts: Account[]) => {
      const current = scanRef.current;
      if (!current || control.current) return;
      const controller = (control.current = new AbortController());
      const viewerId = current.viewer.id;
      const queue = accounts.filter((account) => !keptRef.current.has(account.id));
      setNotice(null);
      setRun({ batch, total: queue.length, done: 0, unfollowed: 0, nextAt: null });
      let unfollowed = 0;
      try {
        const end = await runUnfollow({
          gateway,
          viewerId,
          accounts: queue,
          onlyNonFollowers: batch === 'non_followers',
          intervalSeconds: interval,
          remainingToday: DAILY_LIMIT - (await unfollowedToday(viewerId)),
          isProtected: (id) => keptRef.current.has(id),
          sleep,
          signal: controller.signal,
          onWait: (nextAt) => setRun((state) => state && { ...state, nextAt }),
          onResult: async (account, outcome) => {
            const latest = scanRef.current!;
            const next: Scan =
              outcome === 'follows_you'
                ? { ...latest, followers: [...latest.followers, account] }
                : { ...latest, following: latest.following.filter((item) => item.id !== account.id) };
            showScan(next);
            if (outcome === 'unfollowed') {
              unfollowed += 1;
              setUsedToday(await countUnfollow(viewerId));
            }
            await save(`scan:${viewerId}`, next);
            setRun((state) => state && { ...state, done: state.done + 1, unfollowed, nextAt: null });
            setNotice({ tone: 'info', text: OUTCOME[outcome](account.username) });
          },
        });
        if (end === 'daily_limit') {
          setNotice({ tone: 'info', text: `Limite de ${DAILY_LIMIT} por dia atingido. Continue amanhã para proteger sua conta.` });
        } else if (batch !== 'single') {
          setNotice({ tone: 'info', text: `Pronto. Você deixou de seguir ${unfollowed} ${unfollowed === 1 ? 'conta' : 'contas'}.` });
        }
      } catch (error) {
        if (!isAbort(error)) console.error(error);
        setNotice(
          isAbort(error)
            ? { tone: 'info', text: `Parado. Você deixou de seguir ${unfollowed} ${unfollowed === 1 ? 'conta' : 'contas'}.` }
            : { tone: 'error', text: messageOf(error) },
        );
      } finally {
        control.current = null;
        setRun(null);
      }
    },
    [interval, showScan],
  );

  const alone = useCallback(async (work: () => Promise<void>) => {
    if (!(await exclusively(work))) setNotice({ tone: 'error', text: 'O Follow Radar já está trabalhando em outra aba do Instagram.' });
  }, []);
  const analyze = useCallback(() => alone(startScan), [alone, startScan]);
  const unfollow = useCallback((batch: Batch, accounts: Account[]) => alone(() => startUnfollow(batch, accounts)), [alone, startUnfollow]);

  const stop = useCallback(() => control.current?.abort(), []);

  const toggleKept = useCallback(
    (id: string) => {
      const viewerId = scanRef.current?.viewer.id;
      if (!viewerId) return;
      const next = new Set(keptRef.current);
      if (!next.delete(id)) next.add(id);
      showKept(next);
      void save(`protected:${viewerId}`, [...next]);
    },
    [showKept],
  );

  const checkProfile = useCallback(async (account: Account) => {
    const viewerId = scanRef.current?.viewer.id;
    if (!viewerId) return;
    const details = await gateway.profile(viewerId, account.username);
    const next = { ...(await load(`profiles:${viewerId}`)), [account.id]: details };
    await save(`profiles:${viewerId}`, next);
    setProfiles(next);
  }, []);

  const changeInterval = useCallback((seconds: number) => {
    const next = clampInterval(seconds);
    setIntervalSeconds(next);
    void save('interval', next);
    return next;
  }, []);

  return {
    ready, scan, lost, kept, profiles, interval, usedToday, progress, run, notice, canResume, busy,
    notFollowingBack: scan ? nonFollowers(scan) : [],
    analyze, unfollow, stop, toggleKept, changeInterval, checkProfile,
    dismissNotice: () => setNotice(null),
  };
}
