'use client';

import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Film, Loader2, Play, TriangleAlert } from 'lucide-react';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/Dialog';
import { fetchWithAuth } from '@/lib/api/fetchWithAuth';
import { apiMessage } from '@/lib/api/apiMessage';
import { useI18n } from '@/lib/i18n/I18nProvider';

interface PlaybackSegment {
  start: string;
  duration: number;
  url: string;
}

interface Playing {
  url: string;
  label: string;
}

interface CameraPlaybackDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** `user_cameras.id`; without it there is nothing to ask the edge about. */
  cameraId?: number;
  cameraName: string;
}

/** `YYYY-MM-DD` for today plus `offset` days, in Asia/Bangkok (matches backend window). */
function dayStamp(offset: number): string {
  const target = new Date(Date.now() + offset * 86_400_000);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(target);
}

function formatTime(iso: string, dateLocale: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleTimeString(dateLocale, { hour: '2-digit', minute: '2-digit' });
}

function formatRange(start: string, duration: number, dateLocale: string): string {
  const parsed = new Date(start);
  if (Number.isNaN(parsed.getTime())) return start;
  const end = new Date(parsed.getTime() + duration * 1000);
  return `${formatTime(start, dateLocale)}–${formatTime(end.toISOString(), dateLocale)}`;
}

/**
 * Recorded video for one camera and one day.
 *
 * MediaMTX's playback server has no HLS manifest for recordings — only `/get`,
 * which streams a recorded window as fragmented MP4. That is what a `<video>`
 * element plays directly, so this dialog does not use the live wall's HLS
 * player: pointing it at an `index.m3u8` under `/_playback` was a dead URL.
 */
export default function CameraPlaybackDialog({
  open,
  onOpenChange,
  cameraId,
  cameraName,
}: CameraPlaybackDialogProps) {
  const { t, tr, locale } = useI18n();
  const dateLocale = locale === 'en' ? 'en-US' : 'th-TH';
  const [dayOffset, setDayOffset] = useState(0);
  const [segments, setSegments] = useState<PlaybackSegment[]>([]);
  const [dayStream, setDayStream] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [playing, setPlaying] = useState<Playing | null>(null);
  // The recorded stream is fetched straight from the edge; when it fails the
  // player shows a dead frame unless we say so.
  const [videoError, setVideoError] = useState(false);
  // The edge answers 502 while it is asleep or restarting; without this the
  // dialog was a dead end and the only way to try again was to close it.
  const [reloadKey, setReloadKey] = useState(0);
  const cacheRef = useRef<Map<string, { segments: PlaybackSegment[]; dayStream: string }>>(new Map());
  const lastReloadKeyRef = useRef(0);

  const day = dayStamp(dayOffset);

  useEffect(() => {
    if (!open || !cameraId) return;
    const cacheKey = `${cameraId}:${day}`;
    const isRetry = reloadKey !== lastReloadKeyRef.current;
    lastReloadKeyRef.current = reloadKey;
    if (isRetry) {
      cacheRef.current.delete(cacheKey);
    }

    const cached = cacheRef.current.get(cacheKey);
    if (cached) {
      setLoading(false);
      setError('');
      setSegments(cached.segments);
      setDayStream(cached.dayStream);
      setPlaying(null);
      setVideoError(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError('');
    setSegments([]);
    setDayStream('');
    setPlaying(null);
    setVideoError(false);

    void (async () => {
      try {
        const response = await fetchWithAuth(
          `/api/v1/cameras/${cameraId}/playback?date=${encodeURIComponent(day)}`,
        );
        const body = await response.json().catch(() => null);
        if (cancelled) return;
        if (!response.ok) {
          setError(apiMessage(body, tr('อ่านภาพย้อนหลังไม่สำเร็จ', 'Could not load recordings')));
          return;
        }
        const list = Array.isArray(body?.data?.segments)
          ? (body.data.segments as PlaybackSegment[])
          : [];
        const stream = typeof body?.data?.stream_url === 'string' ? body.data.stream_url : '';
        cacheRef.current.set(cacheKey, { segments: list, dayStream: stream });
        setSegments(list);
        setDayStream(stream);
      } catch {
        if (!cancelled) {
          setError(tr('เชื่อมต่อเซิร์ฟเวอร์กล้องไม่ได้', 'Could not reach the camera server'));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [open, cameraId, day, tr, reloadKey]);

  const play = (url: string, label: string) => {
    if (!url) return;
    setVideoError(false);
    setPlaying({ url, label });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[520px]">
        <DialogHeader>
          <DialogTitle>{tr('ภาพย้อนหลัง', 'Recorded video')}</DialogTitle>
          <DialogDescription>
            {tr(
              'เล่นภาพที่บันทึกไว้ของ “{name}” — เก็บไว้ 7 วันล่าสุด',
              'Replay recordings from “{name}” — the last 7 days are kept',
              { name: cameraName },
            )}
          </DialogDescription>
        </DialogHeader>

        <DialogBody className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setDayOffset((value) => value - 1)}
              disabled={dayOffset <= -6}
              aria-label={tr('วันก่อนหน้า', 'Previous day')}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[var(--surface-grouped)] text-[var(--ink-secondary)] transition-colors hover:text-[var(--ink)] disabled:opacity-40"
            >
              <ChevronLeft size={16} aria-hidden="true" />
            </button>
            <span className="text-[13px] font-semibold text-[var(--ink)]">
              {new Date(`${day}T12:00:00+07:00`).toLocaleDateString(dateLocale, {
                timeZone: 'Asia/Bangkok',
                weekday: 'short',
                day: 'numeric',
                month: 'short',
              })}
            </span>
            <button
              type="button"
              onClick={() => setDayOffset((value) => Math.min(0, value + 1))}
              disabled={dayOffset >= 0}
              aria-label={tr('วันถัดไป', 'Next day')}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[var(--surface-grouped)] text-[var(--ink-secondary)] transition-colors hover:text-[var(--ink)] disabled:opacity-40"
            >
              <ChevronRight size={16} aria-hidden="true" />
            </button>
          </div>

          {playing ? (
            <div className="overflow-hidden rounded-apple-widget bg-black">
              {/* fMP4 from MediaMTX's /get: `controls` gives the viewer the
                  pause/seek they need to find the moment they came for. */}
              <video
                key={playing.url}
                src={playing.url}
                controls
                autoPlay
                playsInline
                preload="metadata"
                aria-label={tr('ภาพย้อนหลัง', 'Recorded video')}
                onError={() => setVideoError(true)}
                className="aspect-video w-full bg-black"
              />
              <div className="flex items-center justify-between gap-2 px-3 py-2">
                <span className="min-w-0 truncate text-[12px] text-white/80">
                  {playing.label}
                </span>
                <button
                  type="button"
                  onClick={() => setPlaying(null)}
                  className="shrink-0 rounded-full px-3 py-1 text-[12px] font-semibold text-white/90 hover:bg-white/10"
                >
                  {tr('กลับไปที่รายการ', 'Back to list')}
                </button>
              </div>
              {videoError && (
                <p role="alert" className="px-3 pb-2 text-[11px] leading-relaxed text-white/70">
                  {t('camera.playbackUnavailable')}
                </p>
              )}
            </div>
          ) : loading ? (
            <div className="flex items-center justify-center gap-2 py-8 text-[12px] text-[var(--ink-muted)]">
              <Loader2 size={16} className="animate-spin" aria-hidden="true" />
              {tr('กำลังอ่านรายการ…', 'Loading recordings…')}
            </div>
          ) : error ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-apple-widget bg-[var(--danger-soft)] px-3 py-2.5 text-[12px] leading-relaxed text-[var(--danger-ink)]"
            >
              <TriangleAlert size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
              <span className="min-w-0 flex-1">{error}</span>
              <button
                type="button"
                onClick={() => setReloadKey((value) => value + 1)}
                className="shrink-0 rounded-full bg-[var(--surface)] px-2.5 py-1 text-[11px] font-bold text-[var(--danger-ink)] ring-1 ring-[var(--hairline)] transition-colors hover:bg-[var(--surface-grouped)] active:scale-[0.96]"
              >
                {t('common.retry')}
              </button>
            </div>
          ) : segments.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-8 text-center text-[12px] text-[var(--ink-muted)]">
              <Film size={20} aria-hidden="true" />
              {tr('วันนี้ยังไม่มีภาพที่บันทึกไว้', 'Nothing was recorded on this day')}
            </div>
          ) : (
            <div className="space-y-2">
              {dayStream && (
                <button
                  type="button"
                  onClick={() => play(dayStream, t('camera.playbackWholeDayShort'))}
                  className="flex w-full items-center justify-center gap-2 rounded-apple-widget bg-[var(--accent-soft)] px-3 py-2.5 text-[13px] font-semibold text-[var(--accent-text)] ring-1 ring-[var(--accent-border)] transition-colors hover:bg-[var(--accent-soft-hover)] active:scale-[0.98]"
                >
                  <Play size={14} aria-hidden="true" />
                  {t('camera.playbackWholeDay')}
                </button>
              )}
              <ul className="max-h-64 divide-y divide-[var(--hairline)] overflow-y-auto rounded-apple-widget border border-[var(--hairline)]">
                {segments.map((segment) => (
                  <li key={segment.start}>
                    <button
                      type="button"
                      onClick={() => play(segment.url, formatRange(segment.start, segment.duration, dateLocale))}
                      className="flex w-full items-center justify-between gap-3 rounded-none px-3 py-2.5 text-left transition-colors hover:bg-[var(--surface-grouped)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--accent)]"
                    >
                      <span className="text-[13px] font-medium text-[var(--ink)]">
                        {formatRange(segment.start, segment.duration, dateLocale)} ·{' '}
                        {Math.round(segment.duration / 60)} {tr('นาที', 'min')}
                      </span>
                      <Play size={14} className="shrink-0 text-[var(--accent-text)]" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
