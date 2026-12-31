'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, ChevronLeft, ChevronRight, RefreshCw, Trophy } from 'lucide-react';
import WidgetSizeToggle from './WidgetSizeToggle';
import { WidgetState } from './WidgetState';
import { fetchWithAuth } from '@/lib/api/fetchWithAuth';
import DatePicker from '@/components/ui/DatePicker';
import SegmentedControl from '@/components/ui/SegmentedControl';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { MatchGroup, MatchRow } from './premierLeague/MatchRow';
import { StandingsTable } from './premierLeague/StandingsTable';
import {
  CACHE_PREFIX,
  CACHE_TTL_MS,
  IDLE_REFRESH_MS,
  LIVE_REFRESH_MS,
  STANDINGS_CACHE_KEY,
  STANDINGS_CACHE_TTL_MS,
  isoDate,
  loadCache,
  newestEventDate,
  parseIso,
  saveCache,
  type FootballData,
  type StandingsData,
} from './premierLeague/types';

export type {
  FootballMatch,
  FootballTeam,
  MatchCard,
  MatchGoal,
  StandingsData,
  StandingTeam,
} from './premierLeague/types';

export default function PremierLeagueWidget({
  width = 1,
  onResize,
}: {
  width?: number;
  onResize?: (size: number) => void;
}) {
  const { tr } = useI18n();
  const [activeTab, setActiveTab] = useState<'matches' | 'standings'>('matches');
  const [data, setData] = useState<FootballData | null>(null);
  const [standingsData, setStandingsData] = useState<StandingsData | null>(null);
  const [standingsLoading, setStandingsLoading] = useState(false);
  const [standingsError, setStandingsError] = useState<string | null>(null);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fromCache, setFromCache] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const load = useCallback(async (date: string | null, opts?: { refresh?: boolean }) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    opts?.refresh ? setRefreshing(true) : setLoading(true);
    setError(null);

    try {
      const query = date ? `?date=${date}` : '';
      const res = await fetchWithAuth(`/api/v1/football/premier-league${query}`, {
        signal: controller.signal,
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`, {
          cause: tr('โหลดผลพรีเมียร์ลีกไม่สำเร็จ', 'Failed to load Premier League results'),
        });
      }
      const result = (await res.json()) as FootballData;
      if (!result.success || !Array.isArray(result.events)) {
        throw new Error('invalid payload', {
          cause: tr('รูปแบบข้อมูลไม่ถูกต้อง', 'Invalid data format'),
        });
      }
      setData(result);
      setFromCache(false);
      saveCache(`${CACHE_PREFIX}:${date ?? 'latest'}`, result);
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') return;
      console.warn('Premier League fetch failed:', err);
      setError(
        (err as { cause?: string })?.cause ||
          tr('เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ', 'Could not reach the server'),
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [tr]);

  const loadStandings = useCallback(async (opts?: { refresh?: boolean }) => {
    const cached = loadCache<StandingsData>(STANDINGS_CACHE_KEY);
    if (!opts?.refresh && cached && Date.now() - cached.savedAt <= STANDINGS_CACHE_TTL_MS) {
      setStandingsData(cached.data);
      return;
    }

    setStandingsLoading(true);
    setStandingsError(null);
    try {
      const res = await fetchWithAuth('/api/v1/football/standings');
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const result = (await res.json()) as StandingsData;
      if (result.success && Array.isArray(result.standings)) {
        setStandingsData(result);
        saveCache(STANDINGS_CACHE_KEY, result);
      } else {
        throw new Error('invalid standings payload');
      }
    } catch (err) {
      console.warn('Standings fetch failed:', err);
      setStandingsError(
        tr('โหลดตารางคะแนนไม่สำเร็จ', 'Failed to load standings'),
      );
    } finally {
      setStandingsLoading(false);
    }
  }, [tr]);

  useEffect(() => {
    const key = `${CACHE_PREFIX}:${selectedDate ?? 'latest'}`;
    const cached = loadCache<FootballData>(key);
    if (cached && Date.now() - cached.savedAt <= CACHE_TTL_MS) {
      setData(cached.data);
      setFromCache(true);
      setLoading(false);
    } else {
      setData(null);
    }
    void load(selectedDate);
  }, [selectedDate, load]);

  useEffect(() => {
    if (activeTab === 'standings' && !standingsData) {
      void loadStandings();
    }
  }, [activeTab, standingsData, loadStandings]);

  useEffect(() => {
    const delay = data?.is_live ? LIVE_REFRESH_MS : IDLE_REFRESH_MS;
    const interval = setInterval(() => void load(selectedDate, { refresh: true }), delay);
    return () => clearInterval(interval);
  }, [data?.is_live, selectedDate, load]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const todayIso = isoDate(new Date());
  const latestDay = newestEventDate(data);
  const anchorDate = selectedDate ?? latestDay ?? todayIso;

  const shiftDay = (delta: number) => {
    const next = parseIso(anchorDate);
    next.setDate(next.getDate() + delta);
    setSelectedDate(isoDate(next));
  };

  const events = data?.events ?? [];
  const live = events.filter((event) => event.state === 'in');
  const finished = events
    .filter((event) => event.state === 'post')
    .sort((a, b) => new Date(b.kickoff ?? 0).getTime() - new Date(a.kickoff ?? 0).getTime());
  const upcoming = events
    .filter((event) => event.state === 'pre')
    .sort((a, b) => new Date(a.kickoff ?? 0).getTime() - new Date(b.kickoff ?? 0).getTime());
  const shownFinished = width === 1 ? finished.slice(0, 6) : finished;
  const loadingFirst = loading && !data;

  return (
    <section
      className="flex h-full flex-col rounded-apple-lg border border-[var(--hairline)] bg-[var(--surface)] p-4 transition-all duration-200 ios-tabular"
      aria-labelledby="epl-widget-title"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-apple-md bg-[var(--accent-soft)] text-[var(--accent-text)]">
            <Trophy size={18} aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h2
              id="epl-widget-title"
              className="truncate text-[16px] font-semibold tracking-tight text-[var(--ink)]"
            >
              {tr('พรีเมียร์ลีก', 'Premier League')}
            </h2>
            <p className="mt-0.5 truncate text-[11px] text-[var(--ink-tertiary)]">
              {loading || refreshing
                ? tr('กำลังอัปเดต...', 'Updating...')
                : data?.is_live
                  ? tr('กำลังแข่งขัน · อัปเดตทุกนาที', 'Live · Updating every minute')
                  : fromCache
                    ? tr('แสดงข้อมูลจากแคช', 'Showing cached data')
                    : data?.is_stale
                      ? tr('ข้อมูลอาจไม่เป็นปัจจุบัน', 'Data may be outdated')
                      : activeTab === 'standings'
                        ? tr('ตารางคะแนน', 'Standings')
                        : tr('{finished} ผล · {upcoming} โปรแกรม', '{finished} results · {upcoming} upcoming', {
                            finished: finished.length,
                            upcoming: upcoming.length,
                          })}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => {
              if (activeTab === 'standings') {
                void loadStandings({ refresh: true });
              } else {
                void load(selectedDate, { refresh: true });
              }
            }}
            aria-label={tr('รีเฟรชผลพรีเมียร์ลีก', 'Refresh Premier League results')}
            title={tr('รีเฟรช', 'Refresh')}
            className="flex h-6 w-6 items-center justify-center rounded-full text-[var(--ink-tertiary)] transition-colors hover:bg-[var(--surface-grouped)] hover:text-[var(--ink)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--accent)] active:scale-[0.95]"
          >
            <RefreshCw
              size={14}
              className={refreshing || standingsLoading ? 'animate-spin' : ''}
              aria-hidden="true"
            />
          </button>
          {onResize && <WidgetSizeToggle value={width} onChange={onResize} sizes={[1, 2, 3]} />}
        </div>
      </div>

      <div className="mt-2.5">
        <SegmentedControl
          label={tr('สลับมุมมองพรีเมียร์ลีก', 'Switch Premier League view')}
          value={activeTab}
          onChange={setActiveTab}
          fullWidth
          options={[
            { value: 'matches', label: tr('ผล & โปรแกรม', 'Matches') },
            { value: 'standings', label: tr('ตารางคะแนน', 'Standings') },
          ]}
        />
      </div>

      {activeTab === 'matches' && (
        <>
          <div className="mt-2.5 flex items-center gap-1">
            <button
              type="button"
              onClick={() => shiftDay(-1)}
              aria-label={tr('วันก่อนหน้า', 'Previous day')}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[var(--ink-secondary)] transition-colors hover:bg-[var(--surface-grouped)] hover:text-[var(--ink)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--accent)] active:scale-[0.95]"
            >
              <ChevronLeft size={16} aria-hidden="true" />
            </button>

            <DatePicker
              value={anchorDate}
              onChange={(val) => setSelectedDate(val || null)}
              ariaLabel={tr('เลือกวันที่ดูผลพรีเมียร์ลีก', 'Select date for Premier League matches')}
              size="sm"
              allowClear={Boolean(selectedDate)}
              className="min-w-0 flex-1 rounded-full"
            />

            <button
              type="button"
              onClick={() => shiftDay(1)}
              aria-label={tr('วันถัดไป', 'Next day')}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[var(--ink-secondary)] transition-colors hover:bg-[var(--surface-grouped)] hover:text-[var(--ink)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--accent)] active:scale-[0.95]"
            >
              <ChevronRight size={16} aria-hidden="true" />
            </button>

            {selectedDate && (
              <button
                type="button"
                onClick={() => setSelectedDate(null)}
                className="small-control shrink-0 rounded-full bg-[var(--accent-soft)] px-2 py-1 text-[11px] font-bold text-[var(--accent-text)] transition-colors hover:bg-[var(--accent-soft-weak)]"
              >
                {tr('ล่าสุด', 'Latest')}
              </button>
            )}
          </div>

          {error && (
            <div className="mt-2.5 flex items-center justify-between gap-2 rounded-apple-widget bg-[var(--danger-soft)] px-3 py-2 text-[12px] font-medium text-[var(--danger-ink)]">
              <span className="flex min-w-0 items-center gap-1.5">
                <AlertCircle size={14} className="shrink-0" aria-hidden="true" />
                <span className="truncate">{error}</span>
              </span>
              <button
                type="button"
                onClick={() => void load(selectedDate, { refresh: true })}
                className="shrink-0 font-bold underline"
              >
                {tr('ลองใหม่', 'Retry')}
              </button>
            </div>
          )}

          {loadingFirst ? (
            <div
              className="mt-3 space-y-2"
              role="status"
              aria-label={tr('กำลังโหลดผลพรีเมียร์ลีก', 'Loading Premier League results')}
            >
              {[1, 2, 3, 4].map((i) => (
                <div
                  key={i}
                  className="h-[62px] animate-pulse rounded-apple-widget bg-[var(--surface-grouped)]"
                />
              ))}
            </div>
          ) : events.length === 0 ? (
            !error && (
              <p className="mt-6 flex flex-1 items-center justify-center text-center text-sm text-[var(--ink-secondary)]">
                {tr('ไม่มีแมตช์ในวันที่เลือก', 'No matches on this date')}
              </p>
            )
          ) : (
            <div className="mt-2.5 max-h-80 space-y-2.5 overflow-y-auto pr-0.5">
              {live.length > 0 && (
                <MatchGroup label={tr('กำลังแข่งขัน', 'Live')}>
                  {live.map((match) => (
                    <MatchRow key={match.id} match={match} live />
                  ))}
                </MatchGroup>
              )}

              {shownFinished.length > 0 && (
                <MatchGroup label={tr('ผลการแข่งขัน', 'Results')}>
                  {shownFinished.map((match) => (
                    <MatchRow key={match.id} match={match} />
                  ))}
                </MatchGroup>
              )}

              {upcoming.length > 0 && (
                <MatchGroup label={tr('โปรแกรมถัดไป', 'Upcoming')}>
                  {upcoming.map((match) => (
                    <MatchRow key={match.id} match={match} />
                  ))}
                </MatchGroup>
              )}
            </div>
          )}
        </>
      )}

      {activeTab === 'standings' &&
        (standingsError && !standingsData ? (
          <div className="mt-3">
            <WidgetState
              kind="error"
              title={standingsError}
              onRetry={() => void loadStandings({ refresh: true })}
            />
          </div>
        ) : (
          <StandingsTable standingsData={standingsData} loading={standingsLoading} />
        ))}
    </section>
  );
}
