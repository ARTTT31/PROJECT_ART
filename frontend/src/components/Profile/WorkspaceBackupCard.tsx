'use client';

import { useState, useRef } from 'react';
import {
  Download,
  Upload,
  Database,
  FileJson,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import { fetchWithAuth } from '@/lib/api/fetchWithAuth';
import { useToast } from '@/components/Toast/ToastProvider';
import { Button } from '@/components/ui/Button';
import { useI18n } from '@/lib/i18n/I18nProvider';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/Dialog';

export interface WorkspaceBackupPayload {
  version: number;
  exportedAt: string;
  /** Name of the app that wrote the file; informational only. */
  source: string;
  data: {
    quickNotes?: unknown[];
    finance?: {
      entries?: unknown[];
      budget?: unknown;
    };
    watchlist?: unknown[];
    quickLinks?: unknown[];
    dashboardLayout?: string | null;
  };
}

export default function WorkspaceBackupCard() {
  const { locale, tr } = useI18n();
  const { success: showSuccess, error: showError } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [isExporting, setIsExporting] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [pendingBackup, setPendingBackup] = useState<WorkspaceBackupPayload | null>(null);
  const [confirmModalOpen, setConfirmModalOpen] = useState(false);

  // ── Handle Export ─────────────────────────────────────────────────────────
  const handleExport = async () => {
    setIsExporting(true);
    try {
      // Fetch notes, finance, watchlist, and quick links in parallel
      const [notesRes, financeRes, watchlistRes, quickLinksRes] = await Promise.all([
        fetchWithAuth('/api/v1/profile/quick-notes'),
        fetchWithAuth('/api/v1/profile/finance'),
        fetchWithAuth('/api/v1/profile/watchlist'),
        fetchWithAuth('/api/v1/profile/quick-links'),
      ]);

      const notesData = notesRes.ok ? await notesRes.json() : { notes: [] };
      const financeData = financeRes.ok ? await financeRes.json() : { entries: [], budget: null };
      const watchlistData = watchlistRes.ok ? await watchlistRes.json() : { symbols: [] };
      const quickLinksData = quickLinksRes.ok ? await quickLinksRes.json() : [];

      const backup: WorkspaceBackupPayload = {
        version: 1,
        exportedAt: new Date().toISOString(),
        source: 'Workspace',
        data: {
          quickNotes: notesData.notes || [],
          finance: {
            entries: financeData.entries || [],
            budget: financeData.budget || null,
          },
          watchlist: watchlistData.symbols || [],
          quickLinks: Array.isArray(quickLinksData) ? quickLinksData : [],
        },
      };

      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const nowStr = new Date().toISOString().split('T')[0];
      const link = document.createElement('a');
      link.href = url;
      link.download = `workspace-backup-${nowStr}.json`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      showSuccess(tr('สำเร็จ', 'Success'), tr('ดาวน์โหลดไฟล์สำรองข้อมูลเรียบร้อยแล้ว', 'Backup file downloaded'));
    } catch (err) {
      console.error('Backup export failed:', err);
      showError(tr('เกิดข้อผิดพลาด', 'Error'), tr('ไม่สามารถส่งออกข้อมูลสำรองได้', 'Could not export backup'));
    } finally {
      setIsExporting(false);
    }
  };

  // ── Handle File Select ───────────────────────────────────────────────────
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const parsed = JSON.parse(event.target?.result as string) as WorkspaceBackupPayload;
        if (!parsed || typeof parsed !== 'object' || !parsed.data) {
          throw new Error(tr('โครงสร้างไฟล์ไม่ถูกต้อง', 'Invalid backup structure'));
        }
        setPendingBackup(parsed);
        setConfirmModalOpen(true);
      } catch (err) {
        console.error('Parse backup file error:', err);
        showError(
          tr('ไฟล์ไม่ถูกต้อง', 'Invalid file'),
          tr('ไฟล์สำรองไม่ถูกต้อง หรือรูปแบบ JSON ผิดพลาด', 'Invalid backup file or malformed JSON'),
        );
      } finally {
        if (fileInputRef.current) fileInputRef.current.value = '';
      }
    };
    reader.readAsText(file);
  };

  // ── Handle Confirm Restore ────────────────────────────────────────────────
  const handleConfirmRestore = async () => {
    if (!pendingBackup) return;
    setIsImporting(true);
    try {
      const { quickNotes, finance, watchlist } = pendingBackup.data;
      const tasks: Promise<Response>[] = [];

      if (Array.isArray(quickNotes)) {
        tasks.push(
          fetchWithAuth('/api/v1/profile/quick-notes', {
            method: 'PUT',
            body: JSON.stringify({ notes: quickNotes }),
          }),
        );
      }

      if (finance && (Array.isArray(finance.entries) || finance.budget !== undefined)) {
        tasks.push(
          fetchWithAuth('/api/v1/profile/finance', {
            method: 'PUT',
            body: JSON.stringify({
              entries: finance.entries || [],
              budget: finance.budget,
            }),
          }),
        );
      }

      if (Array.isArray(watchlist)) {
        tasks.push(
          fetchWithAuth('/api/v1/profile/watchlist', {
            method: 'PUT',
            body: JSON.stringify({ symbols: watchlist }),
          }),
        );
      }

      await Promise.all(tasks);
      showSuccess(tr('สำเร็จ', 'Success'), tr('กู้คืนข้อมูลสำเร็จเรียบร้อยแล้ว!', 'Backup restored successfully.'));
      setConfirmModalOpen(false);
      setPendingBackup(null);

      // Trigger custom events so mounted widgets re-read latest data
      window.dispatchEvent(new Event('profile-data-restored'));
    } catch (err) {
      console.error('Restore failed:', err);
      showError(
        tr('เกิดข้อผิดพลาด', 'Error'),
        tr('กู้คืนข้อมูลไม่สำเร็จ กรุณาลองใหม่อีกครั้ง', 'Could not restore backup, please try again'),
      );
    } finally {
      setIsImporting(false);
    }
  };

  const noteCount = pendingBackup?.data?.quickNotes?.length ?? 0;
  const financeCount = pendingBackup?.data?.finance?.entries?.length ?? 0;
  const watchlistCount = pendingBackup?.data?.watchlist?.length ?? 0;

  return (
    <div
      data-testid="workspace-backup-card"
      className="rounded-apple-lg border border-[var(--hairline)] bg-[var(--surface)] p-5 transition-colors"
    >
      {/* Header */}
      <div className="flex items-center gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-apple-widget bg-[var(--surface-chip)] text-[var(--accent)]">
          <Database className="h-5 w-5" aria-hidden="true" />
        </div>
        <div>
          <h3 className="text-base font-semibold text-[var(--ink)]">
            {tr('สำรองและกู้คืนข้อมูล (Backup & Restore)', 'Backup & Restore')}
          </h3>
          <p className="text-xs text-[var(--ink-secondary)]">
            {tr(
              'ดาวน์โหลดหรือนำเข้าข้อมูลส่วนตัว (โน้ตด่วน, บันทึกการเงิน, รายการติดตาม) เป็นไฟล์ JSON',
              'Export or import personal workspace data (Quick Notes, Finance, Watchlist) as JSON',
            )}
          </p>
        </div>
      </div>

      {/* Action Grid */}
      <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
        {/* Export Box */}
        <div className="flex flex-col justify-between rounded-apple-widget border border-[var(--hairline)] bg-[var(--surface-grouped)] p-4">
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-[var(--ink)]">
              <Download className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
              <span>{tr('ส่งออกข้อมูลสำรอง', 'Export backup')}</span>
            </div>
            <p className="mt-1 text-xs text-[var(--ink-secondary)] leading-relaxed">
              {tr(
                'รวมโน้ตด่วน, บันทึกรายรับ-รายจ่าย, และรายการติดตามหุ้น/ทองคำ ในคลิกเดียว',
                'Bundle quick notes, finance entries, and market watchlist in one file',
              )}
            </p>
          </div>

          <div className="mt-4">
            <Button
              variant="primary"
              size="sm"
              loading={isExporting}
              onClick={handleExport}
              className="w-full py-2 font-semibold"
            >
              {isExporting ? (
                <span>{tr('กำลังรวบรวมข้อมูล...', 'Packaging data...')}</span>
              ) : (
                <>
                  <FileJson className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{tr('ดาวน์โหลดไฟล์สำรอง (.json)', 'Download backup (.json)')}</span>
                </>
              )}
            </Button>
          </div>
        </div>

        {/* Import Box */}
        <div className="flex flex-col justify-between rounded-apple-widget border border-[var(--hairline)] bg-[var(--surface-grouped)] p-4">
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-[var(--ink)]">
              <Upload className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
              <span>{tr('นำเข้าข้อมูลสำรอง', 'Import backup')}</span>
            </div>
            <p className="mt-1 text-xs text-[var(--ink-secondary)] leading-relaxed">
              {tr(
                'กู้คืนข้อมูลจากไฟล์ JSON ที่สำรองไว้ พร้อมหน้าต่างตรวจสอบก่อนยืนยัน',
                'Restore saved data from a JSON backup with a preview step before overwriting',
              )}
            </p>
          </div>

          <div className="mt-4">
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleFileChange}
              className="hidden"
              id="workspace-backup-upload-input"
            />
            <Button
              variant="outline"
              size="sm"
              onClick={() => fileInputRef.current?.click()}
              className="w-full bg-[var(--surface)] py-2 font-semibold"
            >
              <Upload className="h-3.5 w-3.5 text-[var(--ink-secondary)]" aria-hidden="true" />
              <span>{tr('เลือกไฟล์สำรองเพื่อกู้คืน', 'Choose backup file')}</span>
            </Button>
          </div>
        </div>
      </div>

      {/* Confirmation Dialog */}
      <Dialog open={confirmModalOpen} onOpenChange={setConfirmModalOpen}>
        <DialogContent className="sm:max-w-[440px]">
          <DialogHeader>
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--warning-soft)] text-[var(--warning-ink)]">
                <AlertTriangle className="h-4 w-4" aria-hidden="true" />
              </div>
              <DialogTitle>{tr('ยืนยันการกู้คืนข้อมูล', 'Confirm backup restore')}</DialogTitle>
            </div>
            <DialogDescription>
              {tr(
                'การกู้คืนจะนำข้อมูลจากไฟล์สำรองมาแทนที่รายการเดิมที่มีอยู่ในปัจจุบัน',
                'Restoring will replace your current personal items with data from this backup.',
              )}
            </DialogDescription>
          </DialogHeader>

          <DialogBody className="space-y-3 py-2">
            <div className="rounded-apple-md border border-[var(--hairline)] bg-[var(--surface-grouped)] p-3 text-xs space-y-2">
              <div className="font-semibold text-[var(--ink)]">
                {tr('รายการข้อมูลที่พบในไฟล์:', 'Items found in backup:')}
              </div>
              <div className="flex items-center justify-between text-[var(--ink-secondary)]">
                <span>{tr('📝 โน้ตด่วน (Quick Notes)', '📝 Quick Notes')}</span>
                <span className="font-medium text-[var(--ink)]">
                  {tr(`${noteCount} รายการ`, `${noteCount} items`)}
                </span>
              </div>
              <div className="flex items-center justify-between text-[var(--ink-secondary)]">
                <span>{tr('💰 รายรับ – รายจ่าย (Finance)', '💰 Finance')}</span>
                <span className="font-medium text-[var(--ink)]">
                  {tr(`${financeCount} รายการ`, `${financeCount} entries`)}
                </span>
              </div>
              <div className="flex items-center justify-between text-[var(--ink-secondary)]">
                <span>{tr('📈 รายการติดตาม (Watchlist)', '📈 Watchlist')}</span>
                <span className="font-medium text-[var(--ink)]">
                  {tr(`${watchlistCount} สัญลักษณ์`, `${watchlistCount} symbols`)}
                </span>
              </div>
            </div>
            <p className="text-[11px] text-[var(--ink-muted)]">
              {tr('วันเวลาที่สำรอง:', 'Exported at:')}{' '}
              {pendingBackup?.exportedAt
                ? new Date(pendingBackup.exportedAt).toLocaleString(locale === 'en' ? 'en-US' : 'th-TH')
                : tr('ไม่ระบุ', 'Unknown')}
            </p>
          </DialogBody>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setConfirmModalOpen(false)}
              disabled={isImporting}
              className="bg-[var(--surface)] px-4 py-2 font-semibold"
            >
              {tr('ยกเลิก', 'Cancel')}
            </Button>
            <Button
              variant="primary"
              size="sm"
              loading={isImporting}
              onClick={handleConfirmRestore}
              className="px-4 py-2 font-semibold"
            >
              {isImporting ? (
                <span>{tr('กำลังกู้คืน...', 'Restoring...')}</span>
              ) : (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{tr('ยืนยันกู้คืนข้อมูล', 'Restore backup')}</span>
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
