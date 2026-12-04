'use client';

import { useEffect, useState } from 'react';
import { Check, Eye, EyeOff, Loader2, Lock, PanelsTopLeft, Users } from 'lucide-react';
import { fetchWithAuth } from '@/lib/api/fetchWithAuth';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { MENU_LABEL_KEYS } from '@/lib/i18n/messages';
import { canAccessPage, parseAccessiblePages } from '@/utils/accessiblePages';
import { showConfirm, showError, showSuccess } from '@/utils/sweetalert';
import {
  DEFAULT_PAGE_SWITCHES,
  refreshPageSwitches,
  type PageSwitch,
} from '@/hooks/useEnabledPages';
import PageUsersDialog from './PageUsersDialog';
import type { AdminUser } from './userManagementModel';

/**
 * Workspace-wide page switches.
 *
 * This is the single place an admin opens or closes a page for everybody. Only
 * pages that can actually be closed are listed: the index and profile are
 * required, and the admin console / activity log are admin-only, so a switch
 * for them would never change what a member sees.
 */
const isPageAdminOnly = (page: { id: string; adminOnly?: boolean }) =>
  Boolean(page.adminOnly || (page as any).admin_only || page.id === 'admin' || page.id === 'audit');

export default function PageAccessCard() {
  const { t, tr } = useI18n();
  // The API sends the Thai label; the catalogue owns the English one, so a
  // page name is localized in one place instead of falling back to Thai.
  const labelFor = (page: PageSwitch) => {
    const key = MENU_LABEL_KEYS[page.id];
    return key ? t(key) : page.label;
  };
  const [pages, setPages] = useState<PageSwitch[]>(DEFAULT_PAGE_SWITCHES);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  // The audience of a page lives on each account (`accessible_pages`), so the
  // picker reads the account list once instead of asking the server per row.
  const [accounts, setAccounts] = useState<AdminUser[]>([]);
  const [audiencePage, setAudiencePage] = useState<PageSwitch | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetchWithAuth('/api/v1/users/?skip=0&limit=200');
        if (!res.ok) return;
        const rows = (await res.json()) as AdminUser[];
        if (!cancelled && Array.isArray(rows)) setAccounts(rows);
      } catch {
        // The picker simply shows no accounts; the switches stay usable.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  /** Accounts that may open `pageId`, admins aside (they bypass the gate). */
  const holders = (pageId: string) =>
    accounts.filter((account) => account.role !== 'admin' && canAccessPage(account, pageId));

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetchWithAuth('/api/v1/system/pages');
        if (!res.ok) return;
        const body = (await res.json()) as { pages?: PageSwitch[] };
        if (!cancelled && Array.isArray(body.pages)) {
          const mapped: PageSwitch[] = body.pages.map((p: any) => ({
            id: p.id,
            label: p.label,
            required: Boolean(p.required),
            adminOnly: isPageAdminOnly(p),
            enabled: Boolean(p.enabled),
          }));
          setPages(mapped);
        }
      } catch {
        // The defaults above keep the card usable.
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const toggle = (id: string) => {
    setPages((current) =>
      current.map((page) =>
        page.id === id && !page.required ? { ...page, enabled: !page.enabled } : page,
      ),
    );
  };

  const save = async () => {
    const closing = pages.filter((page) => !page.enabled && !page.required && !isPageAdminOnly(page));
    const kept = pages.filter((page) => page.enabled && !isPageAdminOnly(page));

    const confirmed = await showConfirm(
      tr('บันทึกการเปิด/ปิดหน้า?', 'Save page availability?'),
      closing.length > 0
        ? tr(
            `หน้าต่อไปนี้จะถูกซ่อนจากทุกคนใน workspace: ${closing.map(labelFor).join(', ')}`,
            `These pages will be hidden for everyone in the workspace: ${closing.map(labelFor).join(', ')}`,
          )
        : tr(
            `ทุกหน้าจะเปิดใช้งาน: ${kept.map(labelFor).join(', ')}`,
            `All pages will remain enabled: ${kept.map(labelFor).join(', ')}`,
          ),
    );
    if (!confirmed.isConfirmed) return;

    setSaving(true);
    try {
      const enabled = pages.filter((page) => page.enabled).map((page) => page.id);
      const res = await fetchWithAuth('/api/v1/system/pages', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { detail?: string };
        throw new Error(body.detail || `HTTP ${res.status}`);
      }
      const body = (await res.json()) as { pages?: PageSwitch[] };
      if (Array.isArray(body.pages)) setPages(body.pages);
      await refreshPageSwitches();

      showSuccess(
        tr('บันทึกแล้ว', 'Saved'),
        closing.length > 0
          ? tr(
              `ปิด ${closing.length} หน้า — ผู้ใช้จะเห็นผลเมื่อโหลดหน้าใหม่`,
              `Hidden ${closing.length} page(s) — changes take effect on next page load`,
            )
          : tr(
              'ทุกหน้าเปิดใช้งานสำหรับทุกคนใน workspace',
              'All pages are enabled for the workspace',
            ),
      );
    } catch (error) {
      showError(
        tr('บันทึกไม่สำเร็จ', 'Save failed'),
        error instanceof Error ? error.message : tr('กรุณาลองอีกครั้งภายหลัง', 'Please try again later'),
      );
    } finally {
      setSaving(false);
    }
  };

  // Admin-only pages are always open and invisible to members, so they are not
  // part of this list at all.
  const visiblePages = pages.filter((page) => !isPageAdminOnly(page));

  return (
    <section className="overflow-hidden rounded-apple-lg border border-[var(--hairline)] bg-[var(--surface)]">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--hairline-soft)] bg-[var(--surface-subtle)] px-5 py-4 sm:px-6">
        <div className="flex min-w-0 items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-apple-widget bg-[var(--accent-soft)] text-[var(--accent-text)]">
            <PanelsTopLeft size={19} aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h2 className="text-[15px] font-bold tracking-tight text-[var(--ink)]">
              {tr('เปิด/ปิดหน้าใช้งาน', 'Page availability')}
            </h2>
            <p className="mt-0.5 text-[12px] leading-snug text-[var(--ink-muted)]">
              {tr(
                'สวิตช์คือเปิด/ปิดทั้ง workspace — กด “ผู้ใช้” เพื่อเลือกว่าใครได้ใช้หน้านั้น',
                'Toggles apply workspace-wide — click “Users” to pick per-account access',
              )}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void save()}
          disabled={saving}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 py-2 text-[13px] font-bold text-white transition-all hover:bg-[var(--accent-hover)] active:scale-95 disabled:opacity-50"
        >
          {saving ? (
            <Loader2 size={14} className="animate-spin" aria-hidden="true" />
          ) : (
            <Check size={14} aria-hidden="true" />
          )}
          {tr('บันทึก', 'Save')}
        </button>
      </div>

      <div className="divide-y divide-[var(--hairline-soft)]">
        {loading ? (
          <div className="flex min-h-[140px] items-center justify-center" role="status">
            <Loader2 size={20} className="animate-spin text-[var(--ink-tertiary)]" aria-hidden="true" />
          </div>
        ) : visiblePages.map((page) => {
          const locked = page.required;
          const audience = locked ? [] : holders(page.id);
          // The status controls drop below the copy on a phone: side by side,
          // "Required" plus the switch left the description ~120px wide.
          return (
            <div key={page.id} className="flex items-start gap-3 px-5 py-3 sm:px-6">
              <span
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-apple-md ${
                  page.enabled
                    ? 'bg-[var(--success-soft)] text-[var(--success-ink)]'
                    : 'bg-[var(--surface-grouped-2)] text-[var(--ink-tertiary)]'
                }`}
              >
                {page.enabled ? (
                  <Eye size={15} aria-hidden="true" />
                ) : (
                  <EyeOff size={15} aria-hidden="true" />
                )}
              </span>

              <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-semibold text-[var(--ink)]">
                    {labelFor(page)}
                  </p>
                  <p className="text-[12px] text-[var(--ink-tertiary)]">
                    {locked
                      ? tr(
                          'เปิดถาวร — ปิดไม่ได้เพื่อไม่ให้ผู้ใช้ติดค้าง',
                          'Always enabled — required so users cannot get locked out',
                        )
                      : !page.enabled
                        ? tr('ซ่อนจากทุกคนใน workspace', 'Hidden from everyone in this workspace')
                        : audience.length === 0
                          ? tr(
                              'เปิดอยู่ แต่ยังไม่มีใครได้ใช้ — กด “ผู้ใช้” เพื่อเลือก',
                              'Enabled, no members assigned — click “Users” to grant access',
                            )
                          : tr(
                              `ใช้ได้ ${audience.length} บัญชี`,
                              `Available to ${audience.length} ${audience.length === 1 ? 'account' : 'accounts'}`,
                            )}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-2 self-start sm:self-auto">
                  {!locked && (
                    <button
                      type="button"
                      onClick={() => setAudiencePage(page)}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[var(--surface-grouped)] px-3 py-1.5 text-[12px] font-bold text-[var(--ink-secondary)] ring-1 ring-[var(--hairline)] transition-all hover:bg-[var(--surface-chip-2)] hover:text-[var(--ink)] active:scale-95"
                    >
                      <Users size={12} aria-hidden="true" />
                      {tr('ผู้ใช้', 'Users')}
                      <span className="text-[var(--ink-tertiary)]">{audience.length}</span>
                    </button>
                  )}

                  {locked ? (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--surface-grouped-2)] px-2.5 py-1 text-[11px] font-bold text-[var(--ink-tertiary)]">
                      <Lock size={11} aria-hidden="true" /> {tr('จำเป็น', 'Required')}
                    </span>
                  ) : (
                    // `small-control` opts out of the global button min-height rule
                    // in globals.css, which would stretch the track into a circle.
                    <button
                      type="button"
                      role="switch"
                      aria-checked={page.enabled}
                      onClick={() => toggle(page.id)}
                      aria-label={tr(
                        `${page.enabled ? 'ปิด' : 'เปิด'}หน้า ${page.label}`,
                        `${page.enabled ? 'Disable' : 'Enable'} ${labelFor(page)}`,
                      )}
                      className={`small-control relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors duration-200 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 ${
                        page.enabled ? 'bg-[var(--success)]' : 'bg-[var(--surface-chip-2)]'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className="pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow-[0_1px_3px_rgba(0,0,0,0.25)] transition-transform duration-200 ease-in-out"
                        style={{ transform: page.enabled ? 'translateX(22px)' : 'translateX(2px)' }}
                      />
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <PageUsersDialog
        page={audiencePage}
        open={Boolean(audiencePage)}
        onOpenChange={(open) => {
          if (!open) setAudiencePage(null);
        }}
        users={accounts}
        onSaved={(pageId, userIds) => {
          // Reflect the new audience immediately: the row count is derived from
          // the account list, so updating it here keeps the card honest without
          // a second round trip.
          const ids = new Set(userIds);
          setAccounts((current) =>
            current.map((account) => {
              if (account.role === 'admin') return account;
              const granted = parseAccessiblePages(account.accessible_pages).filter(
                (id) => id !== pageId,
              );
              if (ids.has(account.id)) granted.push(pageId);
              return { ...account, accessible_pages: JSON.stringify(granted) };
            }),
          );
          showSuccess(
            tr('บันทึกสิทธิ์แล้ว', 'Access saved'),
            tr(
              'เปิดให้ {count} บัญชี — ผู้ใช้จะเห็นผลเมื่อโหลดหน้าใหม่',
              'Enabled for {count} account(s) — users will see this on reload',
              { count: userIds.length },
            ),
          );
        }}
      />
    </section>
  );
}
