'use client';

import type { FormEvent } from 'react';
import { Check, Loader2, UserMinus } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { SearchField } from '@/components/ui/SearchField';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/Dialog';
import { useI18n } from '@/lib/i18n/I18nProvider';

export interface CameraShareUser {
  id: number;
  username: string;
  name: string;
}

export interface CameraShareRecipient {
  share_id: number;
  user_id: number;
  username: string;
  name: string;
  status: string;
  expires_at?: string | null;
  expired?: boolean;
}

interface CameraShareDialogProps {
  open: boolean;
  cameraName: string;
  query: string;
  options: CameraShareUser[];
  target: CameraShareUser | null;
  expiresInHours: number | null;
  onExpiresChange: (hours: number | null) => void;
  isSearching: boolean;
  isSharing: boolean;
  recipients?: CameraShareRecipient[];
  revokingShareId?: number | null;
  onRevoke?: (recipient: CameraShareRecipient) => void;
  onQueryChange: (value: string) => void;
  onSelect: (user: CameraShareUser) => void;
  onClearTarget: () => void;
  onCancel: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}

/**
 * The share dialog: pick an account, then send an offer the recipient accepts
 * on their own camera page. The sender keeps the only editable copy.
 */
export default function CameraShareDialog({
  open,
  cameraName,
  query,
  options,
  target,
  expiresInHours,
  onExpiresChange,
  isSearching,
  isSharing,
  recipients = [],
  revokingShareId = null,
  onRevoke,
  onQueryChange,
  onSelect,
  onClearTarget,
  onCancel,
  onSubmit,
}: CameraShareDialogProps) {
  const { t, tr } = useI18n();

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onCancel();
      }}
    >
      <DialogContent className="sm:max-w-[420px]">
        <DialogHeader>
          <DialogTitle>{tr('แชร์กล้องให้ผู้ใช้อื่น', 'Share this camera')}</DialogTitle>
          <DialogDescription>
            {tr(
              'ส่งคำขอแชร์กล้อง “{name}” ให้บัญชีผู้รับ — ผู้รับต้องกดรับก่อนจึงจะเห็นกล้อง',
              'Offer “{name}” to the recipient — they see it only after accepting',
              { name: cameraName },
            )}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit}>
          <DialogBody className="space-y-3">
            <div>
              <label
                htmlFor="share-camera-user"
                className="mb-1.5 block text-[12px] font-semibold text-[var(--ink-secondary)]"
              >
                {t('camera.share.findUser')}
              </label>
              <SearchField
                id="share-camera-user"
                value={query}
                onChange={onQueryChange}
                loading={isSearching}
                placeholder={tr('ชื่อหรือ username', 'Name or username')}
                ariaLabel={t('camera.share.findUser')}
              />
            </div>

            {target ? (
              <div className="flex items-center justify-between gap-2 rounded-apple-widget bg-[var(--accent-soft)] px-3.5 py-2.5 ring-1 ring-[var(--accent-border)]">
                <span className="min-w-0">
                  <span className="block truncate text-[13px] font-bold text-[var(--ink)]">
                    {target.name}
                  </span>
                  {target.username && (
                    <span className="block truncate text-[11px] text-[var(--ink-muted)]">
                      @{target.username}
                    </span>
                  )}
                </span>
                <button
                  type="button"
                  onClick={onClearTarget}
                  className="shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold text-[var(--accent-text)] transition-colors hover:bg-[var(--surface-chip)] active:scale-[0.95]"
                >
                  {tr('เปลี่ยน', 'Change')}
                </button>
              </div>
            ) : (
              <div className="ios-grouped-list max-h-48 overflow-y-auto">
                {isSearching ? (
                  <div className="flex items-center justify-center py-4">
                    <Loader2
                      size={16}
                      className="animate-spin text-[var(--ink-tertiary)]"
                      aria-hidden="true"
                    />
                  </div>
                ) : query.trim().length < 2 ? (
                  <p className="px-3 py-4 text-center text-[12px] text-[var(--ink-muted)]">
                    {tr(
                      'พิมพ์ชื่อหรือ username อย่างน้อย 2 ตัวอักษรเพื่อค้นหา',
                      'Type at least 2 characters of a name or username to search',
                    )}
                  </p>
                ) : options.length === 0 ? (
                  <p className="px-3 py-4 text-center text-[12px] text-[var(--ink-muted)]">
                    {tr('ไม่พบผู้ใช้', 'No user found')}
                  </p>
                ) : (
                  <ul className="divide-y divide-[var(--hairline-soft)]">
                    {options.map((user) => (
                      <li key={user.id}>
                        <button
                          type="button"
                          onClick={() => onSelect(user)}
                          className="flex w-full items-center justify-between gap-2 rounded-none px-3.5 py-2.5 text-left transition-colors hover:bg-[var(--surface-grouped)] active:bg-[var(--surface-chip)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--accent)]"
                        >
                          <span className="min-w-0">
                            <span className="block truncate text-[13px] font-semibold text-[var(--ink)]">
                              {user.name}
                            </span>
                            {user.username && (
                              <span className="block truncate text-[11px] text-[var(--ink-muted)]">
                                @{user.username}
                              </span>
                            )}
                          </span>
                          <span className="shrink-0 text-[11px] font-bold text-[var(--accent-text)]">
                            {tr('เลือก', 'Select')}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            <div>
              <p className="mb-1.5 text-[12px] font-semibold text-[var(--ink-secondary)]">
                {tr('ระยะเวลาการแชร์', 'Share duration')}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {[
                  { value: null, label: tr('ไม่หมดอายุ', 'Never') },
                  { value: 24, label: tr('24 ชม.', '24h') },
                  { value: 168, label: tr('7 วัน', '7d') },
                  { value: 720, label: tr('30 วัน', '30d') },
                ].map((opt) => {
                  const active = expiresInHours === opt.value;
                  return (
                    <button
                      key={String(opt.value)}
                      type="button"
                      onClick={() => onExpiresChange(opt.value)}
                      aria-pressed={active}
                      className={[
                        'rounded-full border px-3 py-1 text-[12px] font-semibold transition-all active:scale-[0.95]',
                        active
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                          : 'border-[var(--hairline)] bg-[var(--surface-grouped)] text-[var(--ink-muted)] hover:text-[var(--ink)]',
                      ].join(' ')}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <p className="text-[11px] leading-relaxed text-[var(--ink-muted)]">
              {tr(
                'ผู้รับจะได้รับสิทธิ์ดูภาพอย่างเดียว เจ้าของกล้องยังคงควบคุมและยกเลิกการแชร์ได้ทุกเมื่อ',
                'Recipients get view-only access. You keep control and can revoke access anytime.',
              )}
            </p>

            {recipients.length > 0 && (
              <div className="space-y-1.5 pt-1">
                <p className="text-[12px] font-semibold text-[var(--ink-secondary)]">
                  {tr('ผู้ที่แชร์อยู่แล้ว', 'Shared with')}
                </p>
                <ul className="ios-grouped-list divide-y divide-[var(--hairline-soft)]">
                  {recipients.map((recipient) => {
                    const isRevoking = revokingShareId === recipient.share_id;
                    const isPending = recipient.status === 'pending';
                    return (
                      <li
                        key={recipient.share_id}
                        className="flex items-center justify-between gap-2 px-3 py-2"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-[13px] font-semibold text-[var(--ink)]">
                              {recipient.name}
                            </span>
                            <span className="shrink-0 rounded-full bg-[var(--surface-chip)] px-2 py-0.5 text-[11px] font-medium text-[var(--ink-muted)]">
                              {recipient.expired
                                ? tr('หมดอายุ', 'Expired')
                                : isPending
                                  ? tr('รอตอบรับ', 'Pending')
                                  : tr('รับแล้ว', 'Accepted')}
                            </span>
                          </div>
                          {recipient.username && (
                            <span className="block truncate text-[11px] text-[var(--ink-muted)]">
                              @{recipient.username}
                            </span>
                          )}
                        </div>
                        {onRevoke && (
                          <Button
                            variant="ghost"
                            size="sm"
                            pill
                            loading={isRevoking}
                            onClick={() => onRevoke(recipient)}
                            aria-label={tr('ยกเลิกการแชร์กับ {name}', 'Revoke share for {name}', {
                              name: recipient.name,
                            })}
                            className="shrink-0 px-2.5 text-[11px] font-semibold text-[var(--danger-ink)] hover:bg-[var(--danger-soft)] focus-visible:ring-[var(--danger)]"
                          >
                            {!isRevoking && <UserMinus size={12} aria-hidden="true" />}
                            {tr('ยกเลิกแชร์', 'Revoke')}
                          </Button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </DialogBody>
          <DialogFooter>
            <Button variant="ghost" size="sm" pill onClick={onCancel} className="px-4 py-2 font-semibold text-[var(--ink-secondary)]">
              {tr('ยกเลิก', 'Cancel')}
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              pill
              loading={isSharing}
              disabled={isSharing || !target}
              className="px-5 py-2 font-semibold"
            >
              {!isSharing && <Check size={14} aria-hidden="true" />}
              {isSharing ? tr('กำลังแชร์…', 'Sharing…') : tr('แชร์กล้อง', 'Share')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
