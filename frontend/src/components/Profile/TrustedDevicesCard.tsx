'use client';

import { useCallback, useEffect, useState } from 'react';
import { KeyRound, Loader2, Monitor, RefreshCw, ShieldOff, Smartphone } from 'lucide-react';
import { SectionCard } from './SectionCard';
import { fetchWithAuth } from '@/lib/api/fetchWithAuth';
import { apiMessage } from '@/lib/api/apiMessage';
import { isStepUpRequired } from '@/lib/api/stepUp';
import { useStepUp } from '@/components/Auth/useStepUp';
import { useToast } from '@/components/Toast/ToastProvider';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { showConfirm } from '@/utils/sweetalert';
import { describeDevice, formatRelativeTime, parseUserAgent } from '@/utils/userAgent';

interface TrustedDevice {
  id: number;
  device_label: string | null;
  user_agent: string | null;
  created_at: string | null;
  last_used_at: string | null;
  expires_at: string | null;
}

const ENDPOINT = '/api/v1/auth/2fa/trusted-devices';

/**
 * Browsers that skip the 2FA prompt ("จดจำอุปกรณ์นี้ 30 วัน").
 *
 * Without this list a 30-day bypass is an invisible credential: the only way to
 * withdraw it was to change the password or reset 2FA, which also throws away
 * every other session. Revoking one row here makes that browser ask for a code
 * on its next sign-in and leaves everything else alone.
 */
export function TrustedDevicesCard() {
  const { tr } = useI18n();
  const toast = useToast();
  const [devices, setDevices] = useState<TrustedDevice[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [revokingAll, setRevokingAll] = useState(false);
  const [error, setError] = useState('');
  const { promptStepUp, stepUpDialog } = useStepUp();

  const load = useCallback(async (showSpinner = true) => {
    if (showSpinner) setLoading(true);
    try {
      const response = await fetchWithAuth(ENDPOINT);
      const body = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(
          apiMessage(body, tr('ไม่สามารถโหลดรายการอุปกรณ์ที่จดจำไว้ได้', 'Could not load trusted devices')),
        );
      }
      setDevices(Array.isArray(body?.data) ? (body.data as TrustedDevice[]) : []);
      setError('');
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : tr('ไม่สามารถโหลดรายการอุปกรณ์ที่จดจำไว้ได้', 'Could not load trusted devices'),
      );
    } finally {
      setLoading(false);
    }
  }, [tr]);

  useEffect(() => {
    void load();
  }, [load]);

  const revoke = useCallback(
    async (device: TrustedDevice) => {
      const confirmed = await showConfirm(
        tr('เพิกถอนอุปกรณ์นี้?', 'Revoke this trusted device?'),
        tr(
          'การเข้าสู่ระบบครั้งถัดไปบนอุปกรณ์นี้จะต้องกรอกรหัส 2FA อีกครั้ง',
          'Next sign-in on this device will require a 2FA code again.',
        ),
      );
      if (!confirmed.isConfirmed) return;

      setBusyId(device.id);
      try {
        const response = await fetchWithAuth(`${ENDPOINT}/${device.id}`, {
          method: 'DELETE',
        });
        const body = await response.json().catch(() => null);
        if (!response.ok) {
          throw new Error(
            apiMessage(body, tr('ไม่สามารถเพิกถอนอุปกรณ์นี้ได้', 'Could not revoke trusted device')),
          );
        }
        toast.success(tr('เพิกถอนอุปกรณ์แล้ว', 'Trusted device revoked'));
        await load(false);
      } catch (err) {
        toast.error(
          err instanceof Error
            ? err.message
            : tr('ไม่สามารถเพิกถอนอุปกรณ์นี้ได้', 'Could not revoke trusted device'),
        );
      } finally {
        setBusyId(null);
      }
    },
    [load, toast, tr],
  );

  const revokeAll = useCallback(async () => {
    const confirmed = await showConfirm(
      tr('เพิกถอนอุปกรณ์ที่จดจำไว้ทั้งหมด?', 'Revoke all trusted devices?'),
      tr(
        'ทุกเบราว์เซอร์จะต้องกรอกรหัส 2FA อีกครั้งในการเข้าสู่ระบบครั้งถัดไป',
        'Every browser will require a 2FA code on its next sign-in.',
      ),
    );
    if (!confirmed.isConfirmed) return;

    setRevokingAll(true);
    try {
      const send = () => fetchWithAuth(ENDPOINT, { method: 'DELETE' });
      let response = await send();
      let body = await response.json().catch(() => null);
      if (response.status === 403 && isStepUpRequired(body)) {
        if (!(await promptStepUp())) return;
        response = await send();
        body = await response.json().catch(() => null);
      }
      if (!response.ok) {
        throw new Error(
          apiMessage(body, tr('ไม่สามารถเพิกถอนอุปกรณ์ทั้งหมดได้', 'Could not revoke all trusted devices')),
        );
      }
      toast.success(tr('เพิกถอนอุปกรณ์ที่จดจำไว้ทั้งหมดแล้ว', 'All trusted devices revoked'));
      await load(false);
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : tr('ไม่สามารถเพิกถอนอุปกรณ์ทั้งหมดได้', 'Could not revoke all trusted devices'),
      );
    } finally {
      setRevokingAll(false);
    }
  }, [load, promptStepUp, toast, tr]);

  return (
    <SectionCard
      icon={<KeyRound size={18} aria-hidden="true" />}
      iconBg="bg-[var(--accent-soft)]"
      iconColor="text-[var(--accent-text)]"
      iconRing="ring-[var(--accent-ring)]"
      title={tr('อุปกรณ์ที่จดจำไว้', 'Trusted devices')}
      subtitle={tr(
        'เบราว์เซอร์เหล่านี้ข้ามการกรอกรหัส 2FA จนกว่าจะหมดอายุ — เพิกถอนได้ทุกเมื่อ',
        'These browsers skip the 2FA prompt until expiry — revoke anytime',
      )}
      badge={devices.length > 0 ? `${devices.length}` : undefined}
      action={
        <div className="flex items-center gap-2">
          {devices.length > 0 && (
            <button
              type="button"
              onClick={() => void revokeAll()}
              disabled={revokingAll}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[var(--hairline)] px-3.5 text-[12px] font-semibold text-[var(--danger-ink)] transition-all hover:bg-[var(--danger-soft)] active:scale-[0.95] disabled:opacity-50"
            >
              {revokingAll ? (
                <Loader2 size={14} className="animate-spin" aria-hidden="true" />
              ) : (
                <ShieldOff size={14} aria-hidden="true" />
              )}
              {tr('เพิกถอนทั้งหมด', 'Revoke all')}
            </button>
          )}
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            aria-label={tr('รีเฟรชรายการอุปกรณ์ที่จดจำไว้', 'Refresh trusted devices')}
            className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[var(--hairline)] bg-[var(--surface)] px-3.5 text-[12px] font-semibold text-[var(--ink)] transition-all hover:bg-[var(--surface-grouped)] active:scale-[0.95] disabled:opacity-50"
          >
            <RefreshCw size={14} aria-hidden="true" className={loading ? 'animate-spin' : ''} />
            {tr('รีเฟรช', 'Refresh')}
          </button>
        </div>
      }
    >
      {stepUpDialog}
      {error && (
        <p role="alert" className="mb-3 text-[12px] text-[var(--danger-ink)]">
          {error}
        </p>
      )}

      {loading && devices.length === 0 ? (
        <div className="flex items-center justify-center py-6" role="status">
          <Loader2
            size={18}
            className="animate-spin text-[var(--ink-tertiary)]"
            aria-label={tr('กำลังโหลดรายการอุปกรณ์ที่จดจำไว้', 'Loading trusted devices')}
          />
        </div>
      ) : devices.length === 0 ? (
        <p className="py-4 text-center text-[12px] text-[var(--ink-muted)]">
          {tr(
            'ยังไม่มีอุปกรณ์ที่ถูกจดจำ — เปิดได้จากช่อง “จดจำอุปกรณ์นี้ 30 วัน” ตอนกรอกรหัส 2FA',
            'No trusted devices yet — check “Remember this device for 30 days” when entering your 2FA code',
          )}
        </p>
      ) : (
        <ul className="space-y-2">
          {devices.map((device) => {
            const created = formatRelativeTime(device.last_used_at ?? device.created_at);
            // Days away, not seconds: the exact instant is not actionable.
            const expires = formatRelativeTime(device.expires_at, { seconds: false });
            const DeviceIcon = parseUserAgent(device.user_agent).isMobile ? Smartphone : Monitor;

            return (
              <li
                key={device.id}
                className="flex flex-wrap items-start gap-3 rounded-apple-widget border border-[var(--hairline-soft)] bg-[var(--surface-subtle)] px-3.5 py-3"
              >
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-apple-md bg-[var(--surface)] text-[var(--ink-secondary)] ring-1 ring-[var(--hairline-soft)]">
                  <DeviceIcon size={15} aria-hidden="true" />
                </div>

                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-semibold text-[var(--ink)]">
                    {describeDevice(device.user_agent, device.device_label)}
                  </p>
                  <p className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
                    {tr(`ใช้ล่าสุด ${created.relative}`, `Last used ${created.relative}`)}
                  </p>
                  <p className="text-[11px] text-[var(--ink-tertiary)]">
                    {tr(`ข้ามการยืนยันถึง ${expires.absolute}`, `Skips 2FA until ${expires.absolute}`)}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => void revoke(device)}
                  disabled={busyId === device.id}
                  aria-label={tr(
                    `เพิกถอน ${describeDevice(device.user_agent, device.device_label)}`,
                    `Revoke ${describeDevice(device.user_agent, device.device_label)}`,
                  )}
                  className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-[var(--hairline)] px-3 text-[11px] font-semibold text-[var(--danger-ink)] transition-all hover:bg-[var(--danger-soft)] active:scale-[0.95] disabled:opacity-50"
                >
                  {busyId === device.id ? (
                    <Loader2 size={13} className="animate-spin" aria-hidden="true" />
                  ) : (
                    <ShieldOff size={13} aria-hidden="true" />
                  )}
                  {tr('เพิกถอน', 'Revoke')}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </SectionCard>
  );
}

export default TrustedDevicesCard;
