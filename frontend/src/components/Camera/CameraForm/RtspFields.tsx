'use client';

import { AlertTriangle, RefreshCw, Wifi } from 'lucide-react';
import Select from '@/components/ui/Select';
import { useI18n } from '@/lib/i18n/I18nProvider';
import type { ProbeResult, RtspPreset } from '@/lib/camera/helpers';

interface RtspFieldsProps {
  preset: RtspPreset;
  onPresetChange: (preset: RtspPreset) => void;
  useRawRtsp: boolean;
  onToggleRawRtsp: () => void;
  host: string;
  onHostChange: (value: string) => void;
  port: number;
  onPortChange: (value: number) => void;
  username: string;
  onUsernameChange: (value: string) => void;
  password: string;
  onPasswordChange: (value: string) => void;
  rtspPath: string;
  onRtspPathChange: (value: string) => void;
  url: string;
  onUrlChange: (value: string) => void;
  editingManagedCamera: boolean;
  probeState: ProbeResult | null;
  isProbing: boolean;
  onProbe: () => void;
}

/** RTSP connection block: brand preset, host/port/path or raw URL, and probe. */
export default function RtspFields({
  preset,
  onPresetChange,
  useRawRtsp,
  onToggleRawRtsp,
  host,
  onHostChange,
  port,
  onPortChange,
  username,
  onUsernameChange,
  password,
  onPasswordChange,
  rtspPath,
  onRtspPathChange,
  url,
  onUrlChange,
  editingManagedCamera,
  probeState,
  isProbing,
  onProbe,
}: RtspFieldsProps) {
  const { tr } = useI18n();

  return (
    <div className="space-y-3 rounded-apple-widget border border-[var(--hairline)] bg-[var(--surface-grouped)] p-3">
      <div>
        <label className="block text-xs font-semibold text-[var(--ink)]">
          {tr('ยี่ห้อ / รูปแบบกล้อง', 'Camera brand / preset')}
        </label>
        <Select
          ariaLabel={tr('ยี่ห้อ / รูปแบบกล้อง', 'Camera brand / preset')}
          value={preset}
          onChange={(next) => onPresetChange(next as RtspPreset)}
          size="md"
          options={[
            { value: 'tapo', label: 'TP-Link Tapo (/stream2)' },
            { value: 'hikvision', label: 'Hikvision (/Streaming/Channels/102)' },
            { value: 'dahua', label: 'Dahua (subtype=1)' },
            { value: 'reolink', label: 'Reolink (h264Preview_01_sub)' },
            { value: 'custom', label: tr('กำหนดเอง (Custom RTSP)', 'Custom RTSP') },
          ]}
          className="mt-1 w-full"
        />
      </div>

      {preset === 'custom' && (
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium text-[var(--ink-secondary)]">
            {tr('รูปแบบการกรอก', 'Input mode')}
          </span>
          <button
            type="button"
            onClick={onToggleRawRtsp}
            className="text-[11px] font-semibold text-[var(--accent)] hover:underline"
          >
            {useRawRtsp
              ? tr('สลับเป็นกรอก Host / Port แยก', 'Switch to Host / Port fields')
              : tr('กรอก RTSP URL เต็ม', 'Enter full RTSP URL')}
          </button>
        </div>
      )}

      {preset === 'custom' && useRawRtsp ? (
        <div>
          <label htmlFor="camera-rtsp-raw" className="block text-xs font-semibold text-[var(--ink)]">
            RTSP URL
          </label>
          <input
            id="camera-rtsp-raw"
            type="text"
            value={url}
            onChange={(e) => onUrlChange(e.target.value)}
            placeholder="rtsp://user:pass@ddns-host:49110/stream2"
            className="mt-1 block w-full rounded-apple-widget border border-[var(--hairline)] bg-[var(--surface)] px-3 py-2 font-mono text-xs text-[var(--ink)]"
          />
        </div>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-2">
            <div className="col-span-2">
              <label htmlFor="camera-host" className="block text-xs font-semibold text-[var(--ink)]">
                Host / DDNS <span className="text-[var(--danger)]">*</span>
              </label>
              <input
                id="camera-host"
                type="text"
                required
                value={host}
                onChange={(e) => onHostChange(e.target.value)}
                placeholder="tthanyapong.trueddns.com"
                className="mt-1 block w-full rounded-apple-widget border border-[var(--hairline)] bg-[var(--surface)] px-3 py-2 font-mono text-xs text-[var(--ink)]"
              />
            </div>
            <div>
              <label htmlFor="camera-port" className="block text-xs font-semibold text-[var(--ink)]">
                {tr('พอร์ต (ภายนอก)', 'External Port')}
              </label>
              <input
                id="camera-port"
                type="number"
                min={1}
                max={65535}
                value={port}
                onChange={(e) => onPortChange(Number(e.target.value))}
                placeholder="49110"
                className="mt-1 block w-full rounded-apple-widget border border-[var(--hairline)] bg-[var(--surface)] px-3 py-2 font-mono text-xs text-[var(--ink)]"
              />
            </div>
          </div>
          <p className="text-[11px] leading-relaxed text-[var(--ink-muted)]">
            {tr(
              'ใช้พอร์ตภายนอกที่เปิด Port Forward / TrueDDNS ไว้ (เช่น 49110, 49111) ไม่ใช่ 554 ภายในวง LAN',
              'Use the forwarded external port (e.g. 49110, 49111), not the internal LAN port 554.',
            )}
          </p>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label
                htmlFor="camera-rtsp-user"
                className="block text-xs font-semibold text-[var(--ink)]"
              >
                Username
              </label>
              <input
                id="camera-rtsp-user"
                name="camera-rtsp-user"
                type="text"
                autoComplete="off"
                value={username}
                onChange={(e) => onUsernameChange(e.target.value)}
                placeholder={
                  editingManagedCamera
                    ? tr('เว้นว่างเพื่อใช้ค่าเดิม', 'Leave blank to keep current')
                    : 'ART@IOT31'
                }
                className="mt-1 block w-full rounded-apple-widget border border-[var(--hairline)] bg-[var(--surface)] px-3 py-2 text-xs text-[var(--ink)]"
              />
            </div>
            <div>
              <label
                htmlFor="camera-rtsp-pass"
                className="block text-xs font-semibold text-[var(--ink)]"
              >
                Password
              </label>
              <input
                id="camera-rtsp-pass"
                name="camera-rtsp-pass"
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(e) => onPasswordChange(e.target.value)}
                placeholder={
                  editingManagedCamera
                    ? tr('เว้นว่างเพื่อใช้ค่าเดิม', 'Leave blank to keep current')
                    : '••••••••'
                }
                className="mt-1 block w-full rounded-apple-widget border border-[var(--hairline)] bg-[var(--surface)] px-3 py-2 text-xs text-[var(--ink)]"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="camera-rtsp-path"
              className="block text-xs font-semibold text-[var(--ink)]"
            >
              Stream Path
            </label>
            <input
              id="camera-rtsp-path"
              type="text"
              value={rtspPath}
              onChange={(e) => onRtspPathChange(e.target.value)}
              placeholder="/stream2"
              className="mt-1 block w-full rounded-apple-widget border border-[var(--hairline)] bg-[var(--surface)] px-3 py-2 font-mono text-xs text-[var(--ink)]"
            />
            <p className="mt-1 text-[11px] leading-relaxed text-[var(--ink-muted)]">
              {tr(
                'ระบบจะเข้ารหัส @ และอักขระพิเศษให้อัตโนมัติ (แนะนำ H.264: /stream2 หรือ /stream1 ถ้ากล้องตั้งเป็น H.264 จะคมชัดกว่าโดยไม่กินสเปค)',
                'Special characters are auto-encoded. H.264 (/stream2 or H.264 /stream1) is recommended.',
              )}
            </p>
          </div>
        </>
      )}

      <div className="flex items-center justify-between gap-2 pt-1">
        <button
          type="button"
          onClick={onProbe}
          disabled={isProbing}
          className="inline-flex items-center gap-1.5 rounded-full bg-[var(--surface)] px-3.5 py-1.5 text-xs font-semibold text-[var(--ink)] ring-1 ring-[var(--hairline)] transition-colors hover:bg-[var(--surface-chip)] disabled:opacity-50"
        >
          {isProbing ? (
            <RefreshCw size={12} className="animate-spin" aria-hidden="true" />
          ) : (
            <Wifi size={12} aria-hidden="true" />
          )}
          {tr('ทดสอบการเชื่อมต่อ', 'Test connection')}
        </button>
        {probeState?.codec && (
          <span className="rounded-full bg-[var(--surface)] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[var(--ink-secondary)] ring-1 ring-[var(--hairline)]">
            {probeState.codec}
            {probeState.resolution ? ` · ${probeState.resolution}` : ''}
          </span>
        )}
      </div>

      {probeState && <ProbeVerdict probeState={probeState} />}
    </div>
  );
}

function ProbeVerdict({ probeState }: { probeState: ProbeResult }) {
  const { tr } = useI18n();

  return (
    <div
      className={[
        'rounded-apple-md px-3 py-2 text-[11px] leading-relaxed',
        probeState.error
          ? 'bg-[var(--danger-soft)] text-[var(--danger-ink)]'
          : probeState.warning
            ? 'bg-[var(--warning-soft)] text-[var(--warning-ink)]'
            : 'bg-[var(--success-soft)] text-[var(--success-ink)]',
      ].join(' ')}
    >
      {probeState.error ? (
        probeState.error
      ) : probeState.warning ? (
        <span className="flex items-start gap-1.5">
          <AlertTriangle size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>{probeState.warning}</span>
        </span>
      ) : (
        tr('เชื่อมต่อกล้องสำเร็จ พร้อมใช้งาน!', 'Camera reachable and ready!')
      )}
    </div>
  );
}
