'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Plus, RefreshCw, RotateCcw, Trash2, TrendingUp } from 'lucide-react';
import WidgetSizeToggle from './WidgetSizeToggle';
import { fetchWithAuth } from '@/lib/api/fetchWithAuth';
import {
  clearPending,
  isOffline,
  readCached,
  readPending,
  writeCached,
  writePending,
} from '@/lib/offline/localStore';
import { useOnlineStatus } from '@/lib/offline/useOnlineStatus';
import { useI18n } from '@/lib/i18n/I18nProvider';

interface WatchlistSymbol {
  symbol: string;
  label?: string | null;
}

interface Quote {
  symbol: string;
  price?: number | null;
  change?: number | null;
  change_percent?: number | null;
  currency?: string | null;
  name?: string | null;
}

const MAX_SYMBOLS = 12;
const SYMBOL_PATTERN = /^[A-Z0-9.^=-]{1,24}$/;
const WATCHLIST_OFFLINE_KEY = 'profile/watchlist';

interface WatchlistSnapshot {
  symbols: WatchlistSymbol[];
  quotes: Record<string, Quote>;
}

/**
 * Followed symbols (stocks / crypto / FX) with the latest quote.
 *
 * The list is stored per account; the quotes come from the market endpoint so
 * the browser never talks to Yahoo Finance directly (CSP + rate limits).
 */
export default function WatchlistWidget({
  width = 1,
  onResize,
}: {
  width?: number;
  onResize?: (size: number) => void;
}) {
  const { locale, tr } = useI18n();
  const priceFormat = useMemo(
    () => new Intl.NumberFormat(locale === 'en' ? 'en-US' : 'th-TH', { maximumFractionDigits: 4 }),
    [locale],
  );
  // The mirror keeps the list (and its last quotes) readable without a network.
  const [initial] = useState(() => readCached<WatchlistSnapshot>(WATCHLIST_OFFLINE_KEY));
  const [symbols, setSymbols] = useState<WatchlistSymbol[]>(initial?.data.symbols ?? []);
  const [quotes, setQuotes] = useState<Record<string, Quote>>(initial?.data.quotes ?? {});
  const [loading, setLoading] = useState(initial === null);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingSync, setPendingSync] = useState(
    () => readPending(WATCHLIST_OFFLINE_KEY) !== null,
  );
  const [draft, setDraft] = useState('');
  const [removedItem, setRemovedItem] = useState<{ item: WatchlistSymbol; index: number } | null>(null);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const online = useOnlineStatus();
  // A slow PUT must not land after a newer one and resurrect a removed symbol.
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve());
  const saveSequenceRef = useRef(0);
  const symbolsRef = useRef<WatchlistSymbol[]>(initial?.data.symbols ?? []);
  const quotesRef = useRef<Record<string, Quote>>(initial?.data.quotes ?? {});

  const loadQuotes = useCallback(async (list: WatchlistSymbol[]) => {
    if (list.length === 0) {
      setQuotes({});
      quotesRef.current = {};
      writeCached(WATCHLIST_OFFLINE_KEY, { symbols: list, quotes: {} });
      return;
    }
    // Cached prices stay on screen offline; there is nothing to fetch.
    if (isOffline()) return;
    setRefreshing(true);
    try {
      const codes = list.map((item) => item.symbol).join(',');
      const res = await fetchWithAuth(`/api/v1/market/quotes?symbols=${encodeURIComponent(codes)}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as Quote[];
      const map: Record<string, Quote> = {};
      data.forEach((quote) => {
        map[quote.symbol] = quote;
      });
      setQuotes(map);
      quotesRef.current = map;
      writeCached(WATCHLIST_OFFLINE_KEY, { symbols: list, quotes: map });
      setError(null);
    } catch {
      // Stale prices are better than an empty card; only a missing mirror is
      // worth an alert.
      if (!readCached(WATCHLIST_OFFLINE_KEY)) {
        setError(tr('ดึงราคาล่าสุดไม่สำเร็จ', 'Failed to fetch latest prices'));
      }
    } finally {
      setRefreshing(false);
    }
  }, [tr]);

  const load = useCallback(async () => {
    if (isOffline()) {
      setLoading(false);
      return;
    }
    try {
      const res = await fetchWithAuth('/api/v1/profile/watchlist');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { symbols?: WatchlistSymbol[] };
      const list = Array.isArray(data.symbols) ? data.symbols : [];
      // An offline edit has not reached the server yet; replacing the list with
      // the older server copy would drop it before the flush.
      if (readPending(WATCHLIST_OFFLINE_KEY)) {
        setPendingSync(true);
        return;
      }
      setSymbols(list);
      symbolsRef.current = list;
      writeCached(WATCHLIST_OFFLINE_KEY, { symbols: list, quotes: quotesRef.current });
      await loadQuotes(list);
    } catch {
      if (!readCached(WATCHLIST_OFFLINE_KEY)) {
        setError(tr('โหลดรายการติดตามไม่สำเร็จ', 'Failed to load watchlist'));
      }
    } finally {
      setLoading(false);
    }
  }, [loadQuotes, tr]);

  useEffect(() => {
    void load();
  }, [load]);

  const persist = useCallback((next: WatchlistSymbol[]) => {
    const sequence = ++saveSequenceRef.current;
    // Keep the list locally first; offline it is the only copy until reconnect.
    writeCached(WATCHLIST_OFFLINE_KEY, { symbols: next, quotes: quotesRef.current });
    writePending(WATCHLIST_OFFLINE_KEY, { symbols: next });
    setPendingSync(true);

    const save = async () => {
      try {
        if (isOffline()) return;
        const res = await fetchWithAuth('/api/v1/profile/watchlist', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ symbols: next }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        if (sequence === saveSequenceRef.current) {
          clearPending(WATCHLIST_OFFLINE_KEY);
          setPendingSync(false);
          setError(null);
        }
      } catch {
        if (sequence === saveSequenceRef.current) {
          setError(
            tr(
              'บันทึกในเครื่องแล้ว ระบบจะซิงก์ให้เมื่อกลับมาออนไลน์',
              'Saved locally · will sync when back online',
            ),
          );
        }
      }
    };

    const queued = saveQueueRef.current.then(save, save);
    saveQueueRef.current = queued.then(
      () => undefined,
      () => undefined,
    );
    return queued;
  }, [tr]);

  // Replay a list change queued while offline (here or in a previous session)
  // once the connection is back, then refresh the prices it needs.
  useEffect(() => {
    const flush = () => {
      if (!readPending(WATCHLIST_OFFLINE_KEY)) return;
      void persist(symbolsRef.current);
      void loadQuotes(symbolsRef.current);
    };
    if (!isOffline()) flush();
    window.addEventListener('online', flush);
    return () => window.removeEventListener('online', flush);
  }, [persist, loadQuotes]);

  const addSymbol = (customSymbol?: string) => {
    const symbol = (customSymbol ?? draft).trim().toUpperCase();
    if (!SYMBOL_PATTERN.test(symbol)) {
      setError(
        tr(
          'ชื่อย่อต้องเป็นตัวอักษรหรือตัวเลข เช่น PTT.BK หรือ BTC-USD',
          'Symbol must contain letters or numbers, e.g. PTT.BK or BTC-USD',
        ),
      );
      return;
    }
    if (symbols.some((item) => item.symbol === symbol)) {
      setError(tr('มีรายการนี้อยู่แล้ว', 'Symbol already in watchlist'));
      return;
    }
    if (symbols.length >= MAX_SYMBOLS) {
      setError(tr(`ติดตามได้สูงสุด ${MAX_SYMBOLS} รายการ`, `Up to ${MAX_SYMBOLS} symbols supported`));
      return;
    }
    const next = [...symbols, { symbol }];
    setDraft('');
    setError(null);
    setSymbols(next);
    symbolsRef.current = next;
    void persist(next);
    void loadQuotes(next);
  };

  const removeSymbol = (symbol: string) => {
    const index = symbols.findIndex((item) => item.symbol === symbol);
    const removed = symbols[index];
    if (!removed) return;
    const next = symbols.filter((item) => item.symbol !== symbol);
    setSymbols(next);
    symbolsRef.current = next;
    void persist(next);
    setRemovedItem({ item: removed, index });
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    undoTimerRef.current = setTimeout(() => setRemovedItem(null), 8000);
  };

  const undoRemove = () => {
    if (!removedItem) return;
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    const { item, index } = removedItem;
    setRemovedItem(null);
    if (symbolsRef.current.some((s) => s.symbol === item.symbol)) return;
    const next = [...symbolsRef.current];
    next.splice(Math.min(index, next.length), 0, item);
    setSymbols(next);
    symbolsRef.current = next;
    void persist(next);
    void loadQuotes(next);
  };

  useEffect(() => {
    return () => {
      if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    };
  }, []);

  const up = useMemo(
    () => symbols.filter((item) => (quotes[item.symbol]?.change ?? 0) >= 0).length,
    [symbols, quotes],
  );

  if (loading) {
    return (
      <div
        className="flex h-full min-h-[300px] items-center justify-center rounded-apple-lg border border-[var(--hairline)] bg-[var(--surface)] p-5"
        role="status"
        aria-live="polite"
        aria-label={tr('กำลังโหลดรายการติดตาม', 'Loading watchlist')}
      >
        <Loader2 className="h-5 w-5 animate-spin text-[var(--accent-text)]" aria-hidden="true" />
      </div>
    );
  }

  return (
    <section
      className="flex h-full flex-col rounded-apple-lg border border-[var(--hairline)] bg-[var(--surface)] p-5"
      aria-labelledby="watchlist-title"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-apple-widget bg-[var(--info-soft)] text-[var(--info-ink)]">
            <TrendingUp size={20} aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h3 id="watchlist-title" className="truncate text-[16px] font-semibold tracking-tight text-[var(--ink)]">
              {tr('รายการติดตาม', 'Watchlist')}
            </h3>
            <p className="mt-0.5 truncate text-[12px] text-[var(--ink-tertiary)]">
              {symbols.length > 0
                ? tr(`${symbols.length} สัญลักษณ์ · เพิ่มขึ้น ${up}`, `${symbols.length} symbols · ${up} up`)
                : tr('ติดตามหุ้น คริปโต หรือค่าเงินที่สนใจ', 'Track stocks, crypto, or currencies')}
            </p>
          </div>
        </div>

        {onResize && <WidgetSizeToggle value={width} onChange={onResize} sizes={[1, 2, 3]} />}
      </div>

      <form
        className="mt-4 flex items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          addSymbol();
        }}
      >
        <input
          type="text"
          value={draft}
          onChange={(event) => setDraft(event.target.value.toUpperCase())}
          placeholder={tr('เพิ่มสัญลักษณ์ เช่น PTT.BK', 'Add symbol, e.g. PTT.BK')}
          aria-label={tr('เพิ่มสัญลักษณ์ในรายการติดตาม', 'Add symbol to watchlist')}
          maxLength={24}
          className="liquid-glass-well h-9 min-h-[36px] min-w-0 flex-1 rounded-full px-3.5 text-[16px] sm:text-[13px] uppercase text-[var(--ink)] placeholder:normal-case placeholder:text-[var(--ink-tertiary)] focus:border-[var(--accent)] focus:bg-[var(--surface)] focus:outline-hidden focus:ring-2 focus:ring-[var(--accent-ring)]"
        />
        <button
          type="submit"
          disabled={!draft.trim()}
          aria-label={tr('เพิ่มสัญลักษณ์', 'Add symbol')}
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)] transition-all hover:bg-[var(--accent-soft-hover)] active:scale-95 disabled:opacity-40"
        >
          <Plus size={16} aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => void loadQuotes(symbols)}
          aria-label={tr('รีเฟรชราคา', 'Refresh prices')}
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--surface-grouped-2)] text-[var(--ink)] transition-colors hover:bg-[var(--surface-chip)]"
        >
          <RefreshCw size={16} className={refreshing ? 'animate-spin' : undefined} aria-hidden="true" />
        </button>
      </form>

      {error && (
        <p role="alert" className="mt-2.5 rounded-apple-md bg-[var(--danger-soft)] px-3 py-1.5 text-[12px] text-[var(--danger-ink)]">
          {error}
        </p>
      )}

      {removedItem && (
        <div
          role="status"
          className="mt-2.5 flex items-center justify-between gap-2 rounded-apple-md bg-[var(--surface-grouped)] px-3 py-1.5 text-[12px] text-[var(--ink-secondary)]"
        >
          <span className="truncate">
            {tr(`เลิกติดตาม ${removedItem.item.symbol} แล้ว`, `Removed ${removedItem.item.symbol}`)}
          </span>
          <button
            type="button"
            onClick={undoRemove}
            className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--accent-text)] transition-colors hover:bg-[var(--accent)] hover:text-white active:scale-[0.95]"
          >
            <RotateCcw size={11} aria-hidden="true" />
            {tr('เลิกทำ', 'Undo')}
          </button>
        </div>
      )}

      <ul
        className="mt-3 max-h-[248px] min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-0.5"
        aria-label={tr('รายการติดตาม', 'Watchlist')}
      >
        {symbols.length === 0 ? (
          <li className="flex min-h-[110px] flex-col items-center justify-center rounded-apple-widget border border-dashed border-[var(--hairline)] bg-[var(--surface-subtle)] px-3.5 py-5 text-center text-[13px] text-[var(--ink-tertiary)]">
            <TrendingUp size={20} className="mb-2 text-[var(--ink-faint)]" aria-hidden="true" />
            <span>{tr('ยังไม่มีรายการติดตาม', 'No symbols tracked yet')}</span>
            <span className="mt-0.5 text-[11px]">
              {tr('ลองพิมพ์ PTT.BK, AAPL หรือ BTC-USD', 'Try PTT.BK, AAPL, or BTC-USD')}
            </span>
            <div className="mt-2.5 flex flex-wrap items-center justify-center gap-1.5">
              {['SET50', 'PTT.BK', 'BTC-USD', 'AAPL'].map((quick) => (
                <button
                  key={quick}
                  type="button"
                  onClick={() => addSymbol(quick)}
                  className="inline-flex items-center gap-0.5 rounded-full bg-[var(--surface)] px-2.5 py-1 text-[11px] font-semibold text-[var(--accent-text)] ring-1 ring-[var(--hairline)] hover:bg-[var(--accent)]/10 transition-colors active:scale-[0.95]"
                >
                  +{quick}
                </button>
              ))}
            </div>
          </li>
        ) : (
          symbols.map((item) => {
            const quote = quotes[item.symbol];
            const change = quote?.change ?? null;
            const isUp = (change ?? 0) >= 0;
            return (
              <li
                key={item.symbol}
                className="group flex items-center gap-2.5 rounded-apple-widget bg-[var(--surface-grouped)] px-3 py-2"
              >
                <div className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-bold text-[var(--ink)]">
                    {item.symbol}
                  </span>
                  {quote?.name && (
                    <span className="block truncate text-[11px] text-[var(--ink-tertiary)]">{quote.name}</span>
                  )}
                </div>

                <div className="shrink-0 text-right">
                  <span className="block tabular-nums text-[13px] font-bold text-[var(--ink)]">
                    {quote?.price != null ? priceFormat.format(quote.price) : '—'}
                  </span>
                  {change != null && (
                    <span
                      className={`block tabular-nums text-[11px] font-semibold ${
                        isUp ? 'text-[var(--success-ink)]' : 'text-[var(--danger-ink)]'
                      }`}
                    >
                      {isUp ? '+' : ''}
                      {quote?.change_percent?.toFixed(2)}%
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => removeSymbol(item.symbol)}
                  aria-label={tr(`เลิกติดตาม ${item.symbol}`, `Remove ${item.symbol}`)}
                  className="shrink-0 rounded-full p-1 text-[var(--ink-tertiary)] opacity-100 transition-colors hover:bg-[var(--surface)] hover:text-[var(--danger-ink)] md:opacity-0 md:group-hover:opacity-100"
                >
                  <Trash2 size={14} aria-hidden="true" />
                </button>
              </li>
            );
          })
        )}
      </ul>

      <div className="mt-3 flex items-center justify-between border-t border-[var(--hairline-soft)] pt-2 text-[11px] text-[var(--ink-secondary)]">
        <span>{tr('ราคาจาก Yahoo Finance · อาจล่าช้า', 'Prices from Yahoo Finance · May be delayed')}</span>
        <span className="inline-flex items-center gap-1">
          {refreshing && <Loader2 size={10} className="animate-spin" aria-hidden="true" />}
          {pendingSync
            ? online
              ? tr('รอซิงก์', 'Pending sync')
              : tr('บันทึกในเครื่องแล้ว', 'Saved offline')
            : `${symbols.length}/${MAX_SYMBOLS}`}
        </span>
      </div>
    </section>
  );
}
