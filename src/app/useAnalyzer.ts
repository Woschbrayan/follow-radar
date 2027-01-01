import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isAbort, messageOf } from '../core/errors';
import { applyAnswer, followStatus, pendingChecks, runCheck, type FollowStatus } from '../core/check';
import { missingFollowers } from '../core/lists';
import { emptyCheckpoint, runScan, type Checkpoint } from '../core/scan';
import type { Account, LostFollower, ProfileDetails, Scan } from '../core/types';
import { DAILY_LIMIT, DEFAULT_INTERVAL_S, clampInterval, runUnfollow, type Outcome } from '../core/unfollow';
import { chromeGateway, traces } from '../platform/chromeGateway';
import { demoGateway } from '../platform/demoGateway';
import { isExtension } from '../platform/env';
import { showWorking } from '../platform/host';
import { exclusively } from '../platform/lock';
import { countUnfollow, load, save, unfollowedToday } from '../platform/storage';
import { sleep } from '../platform/timer';

const gateway = isExtension ? chromeGateway : demoGateway;

export type Batch = 'non_followers' | 'everyone' | 'single';
export type Notice = { tone: 'info' | 'error'; text: string };

export interface Checking {
  total: number;
  done: number;
  waitingUntil: number | null;
}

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
  const [checking, setChecking] = useState<Checking | null>(null);
  const [run, setRun] = useState<Run | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [canResume, setCanResume] = useState(false);

  // Long-running work reads these instead of the values captured when it started.
  const scanRef = useRef<Scan | null>(null);
  const lostRef = useRef<LostFollower[]>([]);
  const keptRef = useRef(kept);
  const checkpoint = useRef<Checkpoint | null>(null);
  const control = useRef<AbortController | null>(null);

  const showScan = useCallback((next: Scan | null) => {
    scanRef.current = next;
    setScan(next);
  }, []);

  const showLost = useCallback((next: LostFollower[]) => {
    lostRef.current = next;
    setLost(next);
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
        showLost(savedLost ?? []);
        showKept(new Set(savedKept ?? []));
        setProfiles(savedProfiles ?? {});
        setUsedToday(used);
      }
      traces.unshift(...((await load('traces')) ?? []));
      setReady(true);
    })();
  }, [showKept, showLost, showScan]);

  const busy = progress !== null || checking !== null || run !== null;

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

  const startScan = useCallback(async (): Promise<boolean> => {
    if (control.current) return false;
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
      const current: Scan = { ...result, notFollowing: [], missing: missingFollowers(previous, result) };
      const present = new Set(current.followers.map((account) => account.id));
      const nextLost = (previousLost ?? []).filter((entry) => !present.has(entry.account.id));
      await save(`lost:${id}`, nextLost);
      await save(`scan:${id}`, current);
      await save('lastViewer', id);
      showScan(current);
      showLost(nextLost);
      showKept(new Set(savedKept ?? []));
      setProfiles(savedProfiles ?? {});
      setUsedToday(used);
      return true;
    } catch (error) {
      if (!isAbort(error)) console.error(error);
      setNotice(
        isAbort(error) ? { tone: 'info', text: 'Análise pausada. Continue quando quiser, sem recarregar a página.' } : { tone: 'error', text: messageOf(error) },
      );
      return false;
    } finally {
      control.current = null;
      await save('traces', traces);
      setProgress(null);
      setCanResume((checkpoint.current?.followers.accounts.length ?? 0) > 0);
    }
  }, [showKept, showLost, showScan]);

  const startCheck = useCallback(async () => {
    const start = scanRef.current;
    if (!start || control.current) return;
    const total = pendingChecks(start).length;
    if (total === 0) return;
    const controller = (control.current = new AbortController());
    const viewerId = start.viewer.id;
    const former = new Set((start.missing ?? []).map((account) => account.id));
    setNotice(null);
    setChecking({ total, done: 0, waitingUntil: null });
    try {
      await runCheck({
        gateway,
        scan: start,
        sleep,
        signal: controller.signal,
        onWait: (waitingUntil) => setChecking((state) => state && { ...state, waitingUntil }),
        onAnswer: async (account, follows) => {
          const next = applyAnswer(scanRef.current!, account, follows);
          showScan(next);
          setChecking((state) => state && { ...state, done: state.done + 1 });
          await save(`scan:${viewerId}`, next);
          if (!follows && former.has(account.id)) {
            const others = lostRef.current.filter((entry) => entry.account.id !== account.id);
            showLost([{ account, noticedAt: Date.now() }, ...others]);
            await save(`lost:${viewerId}`, lostRef.current);
          }
        },
      });
    } catch (error) {
      if (!isAbort(error)) {
        console.error(error);
        setNotice({ tone: 'error', text: messageOf(error) });
      }
    } finally {
      control.current = null;
      setChecking(null);
      await save('traces', traces);
    }
  }, [showLost, showScan]);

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
                ? applyAnswer(latest, account, true)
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
  const analyze = useCallback(
    () =>
      alone(async () => {
        if (await startScan()) await startCheck();
      }),
    [alone, startCheck, startScan],
  );
  const check = useCallback(() => alone(startCheck), [alone, startCheck]);
  const unfollow = useCallback((batch: Batch, accounts: Account[]) => alone(() => startUnfollow(batch, accounts)), [alone, startUnfollow]);

  // Accounts left open by an earlier run or an older version are settled without waiting for a click.
  const resumed = useRef(false);
  useEffect(() => {
    if (!ready || resumed.current) return;
    resumed.current = true;
    const saved = scanRef.current;
    if (saved && saved.following.some((account) => followStatus(saved)(account.id) === 'unknown')) void check();
  }, [check, ready]);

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

  const { status, notFollowingBack, unconfirmed } = useMemo(() => {
    const status = scan ? followStatus(scan) : () => 'unknown' as const;
    const withStatus = (wanted: FollowStatus) => (scan?.following ?? []).filter((account) => status(account.id) === wanted);
    return { status, notFollowingBack: withStatus('not_following'), unconfirmed: withStatus('unknown') };
  }, [scan]);

  return {
    ready, scan, lost, kept, profiles, interval, usedToday, progress, run, notice, canResume, busy,
    status, notFollowingBack, unconfirmed, checking,
    analyze, check, unfollow, stop, toggleKept, changeInterval, checkProfile,
    dismissNotice: () => setNotice(null),
  };
}
