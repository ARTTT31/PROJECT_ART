'use client';

import { useCallback, useEffect, useState } from 'react';
import { Loader2, LogOut, Monitor, MonitorSmartphone, RefreshCw, Smartphone } from 'lucide-react';
import { SectionCard } from './SectionCard';
import { fetchWithAuth } from '@/lib/api/fetchWithAuth';
import { apiMessage } from '@/lib/api/apiMessage';
import { isStepUpRequired } from '@/lib/api/stepUp';
import { useStepUp } from '@/components/Auth/useStepUp';
import { useToast } from '@/components/Toast/ToastProvider';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { showConfirm } from '@/utils/sweetalert';
import { describeDevice, formatRelativeTime, parseUserAgent } from '@/utils/userAgent';

interface MySession {
  id: number;
  session_id: string;
  device_label: string | null;
  user_agent: string | null;
  last_activity: string | null;
  created_at: string | null;
  expires_at: string | null;
}

const SESSIONS_ENDPOINT = '/api/v1/profile/sessions';

/**
 * The signed-in account's own devices.
 *
 * The API existed but nothing used it, so a user who spotted an unfamiliar
 * session had to ask an admin. This only ever sees the caller's rows (the
 * backend filters by the token's user id), and never offers to sign out the
 * current device — the logout button already does that.
 */
export function MyDevicesCard() {
  const { tr } = useI18n();
  const toast = useToast();
  const [sessions, setSessions] = useState<MySession[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [revokingOthers, setRevokingOthers] = useState(false);
  const [error, setError] = useState('');
  const [currentSessionId, setCurrentSessionId] = useState<string | null>(null);
  const { promptStepUp, stepUpDialog } = useStepUp();

  useEffect(() => {
    setCurrentSessionId(localStorage.getItem('session_id'));
  }, []);

  const load = useCallback(async (showSpinner = true) => {
    if (showSpinner) setLoading(true);
    try {
      const response = await fetchWithAuth(SESSIONS_ENDPOINT);
      const body = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(
          apiMessage(body, tr('ไม่สามารถโหลดรายการอุปกรณ์ได้', 'Could not load signed-in devices')),
        );
      }
      setSessions(Array.isArray(body?.data) ? (body.data as MySession[]) : []);
      setError('');
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : tr('ไม่สามารถโหลดรายการอุปกรณ์ได้', 'Could not load signed-in devices'),
      );
    } finally {
      setLoading(false);
    }
  }, [tr]);

  useEffect(() => {
    void load();
  }, [load]);

  const revoke = useCallback(
    async (session: MySession) => {
      const label = describeDevice(session.user_agent, session.device_label);
      const confirmed = await showConfirm(
        tr('ออกจากอุปกรณ์นี้?', 'Sign out this device?'),
        tr(
          `เซสชันบน “${label}” จะถูกออกจากระบบทันทีและต้องเข้าสู่ระบบใหม่`,
          `The active session on “${label}” will be signed out immediately and must sign in again.`,
        ),
      );
      if (!confirmed.isConfirmed) return;

      setBusyId(session.session_id);
      try {
        const response = await fetchWithAuth(
          `${SESSIONS_ENDPOINT}/${encodeURIComponent(session.session_id)}`,
          { method: 'DELETE' },
        );
        const body = await response.json().catch(() => null);
        if (!response.ok) {
          throw new Error(
            apiMessage(body, tr('ไม่สามารถออกจากอุปกรณ์นี้ได้', 'Could not sign out this device')),
          );
        }
        toast.success(tr('ออกจากอุปกรณ์นั้นแล้ว', 'Signed out device'));
        await load(false);
      } catch (err) {
        toast.error(
          err instanceof Error
            ? err.message
            : tr('ไม่สามารถออกจากอุปกรณ์นี้ได้', 'Could not sign out this device'),
        );
      } finally {
        setBusyId(null);
      }
    },
    [load, toast, tr],
  );

  const revokeOthers = useCallback(async () => {
    const others = sessions.filter((s) => s.session_id !== currentSessionId);
    if (others.length === 0) return;

    const confirmed = await showConfirm(
      tr('ออกจากอุปกรณ์อื่นทั้งหมด?', 'Sign out all other devices?'),
      tr(
        `${others.length} อุปกรณ์จะต้องเข้าสู่ระบบใหม่ อุปกรณ์นี้ยังใช้งานได้`,
        `${others.length} ${others.length === 1 ? 'device' : 'devices'} will need to sign in again. This device stays signed in.`,
      ),
    );
    if (!confirmed.isConfirmed) return;

    setRevokingOthers(true);
    try {
      // One request, not one per row: the gate asks for the 2FA code once and
      // a loop would ask per device.
      const send = () => fetchWithAuth(SESSIONS_ENDPOINT, { method: 'DELETE' });
      let response = await send();
      let body = await response.json().catch(() => null);
      if (response.status === 403 && isStepUpRequired(body)) {
        if (!(await promptStepUp())) return;
        response = await send();
        body = await response.json().catch(() => null);
      }
      if (!response.ok) {
        toast.error(apiMessage(body, tr('ออกจากอุปกรณ์อื่นไม่สำเร็จ', 'Could not sign out other devices')));
        return;
      }
      toast.success(tr('ออกจากอุปกรณ์อื่นทั้งหมดแล้ว', 'Signed out all other devices'));
      await load(false);
    } finally {
      setRevokingOthers(false);
    }
  }, [currentSessionId, load, promptStepUp, sessions, toast, tr]);

  const others = sessions.filter((s) => s.session_id !== currentSessionId);

  return (
    <SectionCard
      icon={<MonitorSmartphone size={18} aria-hidden="true" />}
      iconBg="bg-[var(--accent-soft)]"
      iconColor="text-[var(--accent-text)]"
      iconRing="ring-[var(--accent-ring)]"
      title={tr('อุปกรณ์ที่เข้าสู่ระบบ', 'Signed-in devices')}
      subtitle={tr(
        'เซสชันที่กำลังเข้าสู่ระบบอยู่ — การออกจากระบบจะมีผลให้อุปกรณ์นั้นหลุดทันที',
        'Active signed-in sessions — revoking signs out that device immediately',
      )}
      badge={tr('เซสชันใช้งานจริง', 'Active sessions')}
      action={
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            aria-label={tr('รีเฟรชรายการอุปกรณ์', 'Refresh device list')}
            className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[var(--hairline)] bg-[var(--surface)] px-3.5 text-[12px] font-semibold text-[var(--ink)] transition-all hover:bg-[var(--surface-grouped)] active:scale-[0.95] disabled:opacity-50"
          >
            <RefreshCw size={14} aria-hidden="true" className={loading ? 'animate-spin' : ''} />
            {tr('รีเฟรช', 'Refresh')}
          </button>
          {others.length > 0 && (
            <button
              type="button"
              onClick={() => void revokeOthers()}
              disabled={revokingOthers}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[var(--hairline)] px-3.5 text-[12px] font-semibold text-[var(--danger-ink)] transition-all hover:bg-[var(--danger-soft)] active:scale-[0.95] disabled:opacity-50"
            >
              {revokingOthers ? (
                <Loader2 size={14} className="animate-spin" aria-hidden="true" />
              ) : (
                <LogOut size={14} aria-hidden="true" />
              )}
              {tr('ออกจากอุปกรณ์อื่น', 'Sign out others')}
            </button>
          )}
        </div>
      }
    >
      {stepUpDialog}
      {error && (
        <p role="alert" className="mb-3 text-[12px] text-[var(--danger-ink)]">
          {error}
        </p>
      )}

      {loading && sessions.length === 0 ? (
        <div className="flex items-center justify-center py-6" role="status">
          <Loader2
            size={18}
            className="animate-spin text-[var(--ink-tertiary)]"
            aria-label={tr('กำลังโหลดรายการอุปกรณ์', 'Loading devices')}
          />
        </div>
      ) : sessions.length === 0 ? (
        <p className="py-4 text-center text-[12px] text-[var(--ink-muted)]">
          {tr('ไม่พบอุปกรณ์ที่เข้าสู่ระบบอยู่', 'No active device sessions found')}
        </p>
      ) : (
        <ul className="space-y-2">
          {sessions.map((session) => {
            const isCurrent = session.session_id === currentSessionId;
            const { relative, absolute } = formatRelativeTime(session.last_activity);
            const DeviceIcon = parseUserAgent(session.user_agent).isMobile ? Smartphone : Monitor;

            return (
              <li
                key={session.session_id}
                className="flex flex-wrap items-start gap-3 rounded-apple-widget border border-[var(--hairline-soft)] bg-[var(--surface-subtle)] px-3.5 py-3"
              >
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-apple-md bg-[var(--surface)] text-[var(--ink-secondary)] ring-1 ring-[var(--hairline-soft)]">
                  <DeviceIcon size={16} aria-hidden="true" />
                </div>

                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-1.5 text-[13px] font-semibold text-[var(--ink)]">
                    <span className="truncate">
                      {describeDevice(session.user_agent, session.device_label)}
                    </span>
                    {isCurrent && (
                      <span className="rounded-full bg-[var(--success-soft)] px-1.5 py-0.5 text-[11px] font-bold text-[var(--success-ink)]">
                        {tr('อุปกรณ์นี้', 'This device')}
                      </span>
                    )}
                  </p>
                  <p className="mt-0.5 text-[11px] text-[var(--ink-muted)]" title={absolute}>
                    {tr(`ใช้งานล่าสุด ${relative}`, `Last active ${relative}`)}
                  </p>
                </div>

                {isCurrent ? (
                  <span className="text-[11px] font-medium text-[var(--ink-tertiary)]">
                    {tr('กำลังใช้งาน', 'Active now')}
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => void revoke(session)}
                    disabled={busyId === session.session_id}
                    aria-label={tr(
                      `ออกจากอุปกรณ์ ${describeDevice(session.user_agent, session.device_label)}`,
                      `Sign out ${describeDevice(session.user_agent, session.device_label)}`,
                    )}
                    className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-[var(--hairline)] px-3 text-[11px] font-semibold text-[var(--danger-ink)] transition-all hover:bg-[var(--danger-soft)] active:scale-[0.95] disabled:opacity-50"
                  >
                    {busyId === session.session_id ? (
                      <Loader2 size={14} className="animate-spin" aria-hidden="true" />
                    ) : (
                      <LogOut size={14} aria-hidden="true" />
                    )}
                    {tr('ออก', 'Sign out')}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </SectionCard>
  );
}
