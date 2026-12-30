'use client';

import PageAccessGuard from '@/components/Auth/PageAccessGuard';
import { usePageHeading } from '@/components/ui/PageHeader';
import SegmentedControl from '@/components/ui/SegmentedControl';
import {
  AlertTriangle,
  Camera,
  Loader2,
  Plus,
  RefreshCw,
  Shield,
  Sparkles,
} from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import CameraPicker from '@/components/Camera/CameraPicker';
import CameraShareDialog from '@/components/Camera/CameraShareDialog';
import CameraWall from '@/components/Camera/CameraWall';
import CameraFormDialog from '@/components/Camera/CameraFormDialog';
import CameraShareInvites from '@/components/Camera/CameraShareInvites';
import BandwidthCard from '@/components/Camera/BandwidthCard';
import { useCameraStreams } from '@/hooks/camera/useCameraStreams';
import { useCameraForm } from '@/hooks/camera/useCameraForm';
import { useCameraWall } from '@/hooks/camera/useCameraWall';
import { useCameraShares } from '@/hooks/camera/useCameraShares';
import { fetchWithAuth } from '@/lib/api/fetchWithAuth';
import { showToast, showDeleteConfirm } from '@/utils/sweetalert';
import { useI18n } from '@/lib/i18n/I18nProvider';
import PullToRefresh from '@/components/Layout/PullToRefresh';

export default function CameraPage() {
  const { user } = useAuth();
  const { t, tr } = useI18n();
  const headingRef = usePageHeading(t('page.camera'));

  const cameraData = useCameraStreams();
  const form = useCameraForm({
    streams: cameraData.streams,
    setStreams: cameraData.setStreams,
    setActiveCameraId: cameraData.setActiveCameraId,
    persistStreams: cameraData.persistStreams,
    resetCameraPlayback: cameraData.resetCameraPlayback,
  });
  const wall = useCameraWall({
    streams: cameraData.streams,
    loadedSnapshot: cameraData.loadedSnapshot,
    activeCameraId: cameraData.activeCameraId,
    setActiveCameraId: cameraData.setActiveCameraId,
    activeCamera: cameraData.activeCamera,
    wakeManagedPath: cameraData.wakeManagedPath,
    retryCamera: cameraData.retryCamera,
    persistStreams: cameraData.persistStreams,
    hlsStates: cameraData.hlsStates,
    levelCounts: cameraData.levelCounts,
    setRefreshing: cameraData.setRefreshing,
    isDialogOpen: form.isDialogOpen,
  });
  const shares = useCameraShares({
    onAccepted: (cam) => {
      cameraData.setStreams((prev) =>
        prev.some((item) => item.id === cam.id) ? prev : [cam, ...prev],
      );
      cameraData.setActiveCameraId(cam.id);
      wall.addCameraToWall(cam.id);
    },
  });

  const {
    isClient,
    streams,
    setStreams,
    activeCameraId,
    setActiveCameraId,
    loadingCameras,
    mediamtxConfigured,
    persistStreams,
    activeCamera,
  } = cameraData;

  const handleDeleteCamera = async (camId: string, camName: string) => {
    const confirm = await showDeleteConfirm(
      tr('ต้องการลบกล้องนี้หรือไม่?', 'Delete this camera?'),
      tr('ลบกล้อง "{name}" ออกจากระบบ', 'Remove camera "{name}" from the workspace', {
        name: camName,
      }),
    );
    if (!confirm.isConfirmed) return;

    const target = streams.find((s) => s.id === camId);
    if (target?.managedId) {
      try {
        const res = await fetchWithAuth(`/api/v1/cameras/${target.managedId}`, {
          method: 'DELETE',
        });
        if (!res.ok) {
          showToast(tr('ลบกล้องไม่สำเร็จ', 'Could not delete camera'), 'error');
          return;
        }
      } catch {
        showToast(tr('ลบกล้องไม่สำเร็จ', 'Could not delete camera'), 'error');
        return;
      }
    }

    const updated = streams.filter((s) => s.id !== camId);
    if (target?.managedId) {
      setStreams(updated);
    } else {
      await persistStreams(updated);
    }

    // Everything keyed by the deleted id goes with it, or the wall keeps a hole
    // and the list keeps showing the camera's last state.
    wall.removeDeletedCamera(camId, updated);
    cameraData.forgetCameraState(camId);
    if (activeCameraId === camId) {
      setActiveCameraId(updated[0]?.id || '');
    }
    showToast(tr('ลบกล้องสำเร็จ', 'Camera deleted'), 'success');
  };

  if (!isClient) {
    return (
      <div
        className="flex flex-col gap-5"
        role="status"
        aria-label={tr('กำลังโหลดหน้ากล้องวงจรปิด', 'Loading the CCTV page')}
        aria-busy="true"
      >
        <section className="w-full">
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <div className="h-8 w-44 animate-pulse rounded-full bg-[var(--surface-grouped)]" />
            <div className="h-8 w-36 animate-pulse rounded-full bg-[var(--surface-grouped)]" />
          </div>
          <div className="grid grid-cols-1 gap-2">
            <div className="flex aspect-video w-full items-center justify-center rounded-apple-lg border border-[var(--hairline)] bg-[var(--surface)]">
              <Loader2
                size={22}
                className="animate-spin text-[var(--ink-tertiary)]"
                aria-hidden="true"
              />
            </div>
          </div>
        </section>
      </div>
    );
  }

  return (
    <PageAccessGuard page="camera">
      <PullToRefresh>
      <div className="flex flex-col gap-5">
        <section className="liquid-glass-surface rounded-[22px] p-3.5 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
            <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-apple-widget bg-[var(--accent-soft)] text-[var(--accent-text)] sm:h-10 sm:w-10">
                <Camera size={19} aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <h1
                  ref={headingRef}
                  className="text-apple-title2 font-semibold tracking-tight text-[var(--ink)] sm:text-apple-title1"
                >
                  {t('page.camera')}
                </h1>
                <p className="mt-0.5 hidden text-[13px] text-[var(--ink-muted)] sm:block">
                  {tr('ดูภาพสดและจัดการกล้องของคุณ', 'View live streams and manage your cameras')}
                </p>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              {streams.length > 0 && (
                <button
                  type="button"
                  onClick={cameraData.handleRefresh}
                  disabled={cameraData.refreshing}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[var(--hairline)] bg-[var(--surface-grouped)] px-3 text-[12px] font-semibold text-[var(--ink)] transition-all hover:bg-[var(--surface-chip)] active:scale-[0.95] disabled:opacity-50 sm:px-3.5"
                  aria-label={tr('รีเฟรช', 'Refresh')}
                >
                  <RefreshCw
                    size={13}
                    className={cameraData.refreshing ? 'animate-spin' : ''}
                    aria-hidden="true"
                  />
                  <span className="hidden sm:inline">{tr('รีเฟรช', 'Refresh')}</span>
                </button>
              )}
              <button
                type="button"
                onClick={form.openAddDialog}
                className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[var(--accent)] px-3.5 text-[12px] font-semibold text-white transition-all hover:bg-[var(--accent-hover)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 active:scale-[0.95] sm:px-4"
                aria-label={tr('เพิ่มกล้องใหม่', 'Add a camera')}
              >
                <Plus size={14} aria-hidden="true" />
                <span>{tr('เพิ่มกล้อง', 'Add camera')}</span>
              </button>
            </div>
          </div>

          {streams.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--hairline-soft)] pt-2.5 sm:mt-4 sm:pt-3">
              <SegmentedControl
                label={tr('จำนวนกล้องที่แสดงพร้อมกัน', 'Cameras shown at once')}
                className="w-auto"
                value={String(wall.viewCount)}
                onChange={(next) => wall.applyViewCount(Number(next) as 1 | 2 | 4)}
                options={[
                  { value: '1', label: tr('1 กล้อง', '1 cam') },
                  { value: '2', label: tr('2 กล้อง', '2 cams') },
                  { value: '4', label: tr('4 กล้อง', '4 cams') },
                ]}
              />
              <button
                type="button"
                onClick={() => wall.setSharp((value) => !value)}
                aria-pressed={wall.sharp}
                disabled={wall.viewCount === 1 || wall.singleRendition}
                title={
                  wall.viewCount === 1
                    ? tr(
                        '1 กล้องเล่นที่ความละเอียดเต็มอยู่แล้ว ปุ่มนี้ใช้ในโหมด 2/4 กล้อง',
                        'One camera already plays at full resolution; this switch applies in the 2 and 4 camera views',
                      )
                    : wall.singleRendition
                      ? tr(
                          'สตรีมนี้ส่งความละเอียดระดับเดียว จึงไม่มีระดับให้สลับ',
                          'This stream publishes a single rendition, so there is nothing to switch',
                        )
                      : tr(
                          'ปิดการลดความละเอียดตามขนาดช่อง เพื่อภาพที่คมที่สุด (ใช้เน็ตมากขึ้น)',
                          'Keep the full resolution instead of matching the tile size (uses more bandwidth)',
                        )
                }
                className={[
                  'items-center gap-1.5 rounded-full border border-[var(--hairline)] px-3 py-1.5 text-[12px] font-semibold transition-all active:scale-[0.95] disabled:cursor-not-allowed disabled:opacity-40',
                  wall.viewCount === 1 || wall.singleRendition
                    ? 'hidden sm:inline-flex'
                    : 'inline-flex',
                  wall.sharp && wall.viewCount > 1 && !wall.singleRendition
                    ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                    : 'bg-[var(--surface-grouped)] text-[var(--ink-muted)] hover:text-[var(--ink)]',
                ].join(' ')}
              >
                <Sparkles size={12} aria-hidden="true" />
                <span>{tr('ชัดสุด', 'Sharp')}</span>
              </button>
            </div>
          )}
        </section>
        <CameraShareInvites
          invites={shares.shareInvites}
          respondingShareId={shares.respondingShareId}
          onAccept={(invite) => void shares.handleAcceptShare(invite)}
          onDecline={(invite) => void shares.handleDeclineShare(invite)}
        />

        {/* ── Main layout ─────────────────────────────────────────────── */}
        {!mediamtxConfigured && streams.some((cam) => cam.managedId) && (
          <div
            role="status"
            className="flex items-start gap-2.5 rounded-apple-lg bg-[var(--warning-soft)] px-4 py-3 text-[13px] leading-relaxed text-[var(--warning-ink)]"
          >
            <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span>
              {tr(
                'ยังเชื่อมต่อเซิร์ฟเวอร์กล้องไม่ได้ กรุณาติดต่อผู้ดูแลระบบ',
                'Cannot connect to the camera server right now. Please contact an administrator.',
              )}
            </span>
          </div>
        )}

        {loadingCameras && streams.length === 0 ? (
          <div
            className="flex flex-col gap-5"
            role="status"
            aria-label={tr('กำลังโหลดกล้อง', 'Loading cameras')}
          >
            <section className="w-full">
              <div className="mb-2.5 flex items-center justify-between gap-2">
                <div className="h-8 w-44 animate-pulse rounded-full bg-[var(--surface-grouped)]" />
                <div className="h-8 w-36 animate-pulse rounded-full bg-[var(--surface-grouped)]" />
              </div>
              <div
                className={`grid gap-2 ${wall.viewCount === 1 ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2'}`}
              >
                {Array.from({ length: wall.viewCount }, (_, index) => (
                  <div
                    key={`loading-slot-${index}`}
                    className="flex aspect-video w-full items-center justify-center rounded-apple-lg border border-[var(--hairline)] bg-[var(--surface)]"
                  >
                    <Loader2
                      size={22}
                      className="animate-spin text-[var(--ink-tertiary)]"
                      aria-hidden="true"
                    />
                  </div>
                ))}
              </div>
            </section>
          </div>
        ) : streams.length === 0 ? (
          <div className="liquid-glass-surface flex flex-col items-center justify-center rounded-[22px] px-6 py-16 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-apple-lg bg-[var(--surface-grouped)] text-[var(--ink-muted)]">
              <Camera size={26} aria-hidden="true" />
            </div>
            <h2 className="mt-4 text-base font-bold text-[var(--ink)]">
              {t('camera.empty.title')}
            </h2>
            <p className="mt-1.5 max-w-md text-xs leading-relaxed text-[var(--ink-muted)]">
              {tr(
                'เพิ่มกล้องวงจรปิดของคุณเองด้วย RTSP หรือลิงก์ HLS (.m3u8) กล้องที่เพิ่มจะเห็นเฉพาะในบัญชีนี้เท่านั้น',
                'Add your own CCTV camera via RTSP or HLS (.m3u8). Cameras are private to your account.',
              )}
            </p>
            <button
              type="button"
              onClick={form.openAddDialog}
              className="mt-5 inline-flex items-center gap-2 rounded-full bg-[var(--accent)] px-5 py-2.5 text-[13px] font-semibold text-white transition-all duration-150 hover:bg-[var(--accent-hover)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 active:scale-[0.95]"
            >
              <Plus size={16} aria-hidden="true" />
              {t('camera.empty.add')}
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-5">
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start xl:grid-cols-[minmax(0,1fr)_360px]">
              <CameraWall
                cameraData={cameraData}
                wall={wall}
                onOpenEdit={form.openEditDialog}
              />

              {/* Camera List Sidebar */}
              <div className="w-full">
                <div className="liquid-glass-surface rounded-[22px] p-4 sm:p-5">
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <h2 className="flex items-center gap-2.5 text-[15px] font-bold text-[var(--ink)]">
                      <div className="flex h-8 w-8 items-center justify-center rounded-apple-md bg-[var(--surface-grouped)]">
                        <Shield size={16} className="text-[var(--ink)]" aria-hidden="true" />
                      </div>
                      {tr('กล้องของคุณ ({count})', 'Your cameras ({count})', {
                        count: streams.length,
                      })}
                    </h2>
                  </div>

                  <CameraPicker
                    items={wall.pickerItems}
                    onPick={wall.pickCamera}
                    onEdit={(cameraId) => {
                      const cam = streams.find((c) => c.id === cameraId);
                      if (cam) form.openEditDialog(cam);
                    }}
                    onDelete={(cameraId) => {
                      const cam = streams.find((c) => c.id === cameraId);
                      if (cam) void handleDeleteCamera(cam.id, cam.name);
                    }}
                    onShare={(cameraId) => {
                      const cam = streams.find((c) => c.id === cameraId);
                      if (cam) shares.openShare(cam);
                    }}
                    onReorder={wall.reorderCameras}
                  />
                </div>
              </div>
            </div>

            {/* Outbound bandwidth of the host serving these streams. Admin only,
                and absent entirely when no provider is configured. */}
            {user?.role === 'admin' && <BandwidthCard />}
          </div>
        )}

        <CameraFormDialog form={form} />

        <CameraShareDialog
          open={Boolean(shares.shareCamera)}
          cameraName={shares.shareCamera?.name ?? ''}
          query={shares.shareQuery}
          options={shares.shareOptions}
          target={shares.shareTarget}
          isSearching={shares.isSearchingTargets}
          isSharing={shares.isSharing}
          recipients={shares.shareRecipients}
          revokingShareId={shares.revokingShareId}
          onRevoke={shares.handleRevokeShare}
          onQueryChange={(value) => {
            shares.setShareQuery(value);
            shares.setShareTarget(null);
          }}
          onSelect={(target) => {
            shares.setShareTarget(target);
            shares.setShareQuery(target.username || target.name);
          }}
          onClearTarget={() => {
            shares.setShareTarget(null);
            shares.setShareQuery('');
          }}
          onCancel={shares.closeShareDialog}
          onSubmit={shares.handleShareCamera}
        />
      </div>
      </PullToRefresh>
    </PageAccessGuard>
  );
}
