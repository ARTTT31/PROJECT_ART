'use client';

import { useI18n } from '@/lib/i18n/I18nProvider';
import type { DialogStreamMode } from '@/lib/camera/helpers';

interface StreamUrlFieldProps {
  streamType: DialogStreamMode;
  value: string;
  onChange: (value: string) => void;
}

/** Stream / snapshot URL input for non-RTSP camera types. */
export default function StreamUrlField({ streamType, value, onChange }: StreamUrlFieldProps) {
  const { tr } = useI18n();

  if (streamType === 'simulated' || streamType === 'rtsp') return null;

  return (
    <div>
      <label htmlFor="camera-url" className="block text-xs font-semibold text-[var(--ink)]">
        {tr('URL สตรีม / Snapshot URL', 'Stream URL / snapshot URL')}{' '}
        <span className="text-[var(--danger)]">*</span>
      </label>
      <input
        id="camera-url"
        type="url"
        required
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={
          streamType === 'snapshot'
            ? 'http://192.168.1.50/snapshot.jpg'
            : streamType === 'mjpeg'
              ? 'http://192.168.1.50:8080/video.mjpg'
              : 'https://mediamtx.onrender.com/front-door/index.m3u8'
        }
        className="mt-1 block w-full rounded-apple-widget border border-[var(--hairline)] bg-[var(--surface-grouped)] px-3 py-2 font-mono text-xs text-[var(--ink)] transition-colors focus:border-[var(--accent)] focus:bg-[var(--surface)] focus:outline-hidden focus:ring-2 focus:ring-[var(--accent-ring)]"
      />
      {streamType === 'hls' && (
        <p className="mt-1 text-[11px] leading-relaxed text-[var(--ink-muted)]">
          {tr(
            'ใช้ URL Manifest .m3u8 ของ MediaMTX และเปิด CORS ให้โดเมนนี้',
            'Use the MediaMTX .m3u8 manifest URL and allow this origin in CORS.',
          )}
        </p>
      )}
    </div>
  );
}
