'use client';

import { useState } from 'react';
import PageAccessGuard from '@/components/Auth/PageAccessGuard';
import { AlertTriangle, Camera, Loader2, Plus, Shield } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import CameraPicker from '@/components/Camera/CameraPicker';
import CameraShareDialog from '@/components/Camera/CameraShareDialog';
import CameraPlaybackDialog from '@/components/Camera/CameraPlaybackDialog';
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
import type { CameraStreamConfig } from '@/types';

export default function CameraPage() {
  const { user } = useAuth();
  const { tr } = useI18n();
  const [playbackCamera, setPlaybackCamera] = useState<CameraStreamConfig | null>(null);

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
      <div className="flex flex-col gap-5">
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
            className="flex items-start gap-2.5 rounded-apple-lg bg-[var(--warning-soft)] px-4 py-3 text-[12.5px] leading-relaxed text-[var(--warning-ink)]"
          >
            <AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span>
              {tr(
                'เซิร์ฟเวอร์กล้อง (MediaMTX) ยังไม่ได้ตั้งค่า — กล้องที่ผูกบัญชีไว้เล่นภาพไม่ได้ ผู้ดูแลระบบต้องตั้งค่า CCTV_MEDIAMTX_URL และ CCTV_CONTROL_SECRET',
                'The camera server (MediaMTX) is not configured — saved cameras cannot play. An admin has to set CCTV_MEDIAMTX_URL and CCTV_CONTROL_SECRET.',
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
          <div className="flex flex-col items-center justify-center rounded-apple-lg border border-[var(--hairline)] bg-[var(--surface)] px-6 py-16 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-apple-lg bg-[var(--surface-grouped)] text-[var(--ink-muted)]">
              <Camera size={26} aria-hidden="true" />
            </div>
            <h2 className="mt-4 text-base font-bold text-[var(--ink)]">
              {tr('ยังไม่มีกล้องในบัญชีนี้', 'No cameras yet')}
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
              <Plus size={15} aria-hidden="true" />
              {tr('เพิ่มกล้องตัวแรก', 'Add your first camera')}
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-5">
            <CameraWall
              cameraData={cameraData}
              wall={wall}
              onOpenPlayback={() => setPlaybackCamera(activeCamera ?? null)}
              onOpenEdit={form.openEditDialog}
              onOpenAdd={form.openAddDialog}
            />

            {/* Camera List Sidebar */}
            <div className="w-full">
              <div className="rounded-apple-lg border border-[var(--hairline)] bg-[var(--surface)] p-4 sm:p-5">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <h2 className="flex items-center gap-2.5 text-[15px] font-bold text-[var(--ink)]">
                    <div className="flex h-8 w-8 items-center justify-center rounded-apple-md bg-[var(--surface-grouped)]">
                      <Shield size={15} className="text-[var(--ink)]" aria-hidden="true" />
                    </div>
                    {tr('กล้องของคุณ ({count})', 'Your cameras ({count})', {
                      count: streams.length,
                    })}
                  </h2>
                </div>

                <p className="mb-3 text-[12px] leading-relaxed text-[var(--ink-muted)]">
                  {wall.viewCount > 1
                    ? tr(
                        'แตะกล้องเพื่อเพิ่มหรือเอาออกจากช่อง · ลากการ์ดเพื่อสลับตำแหน่ง',
                        'Tap a camera to add it to or remove it from the wall · drag a card to reorder',
                      )
                    : tr(
                        'แตะกล้องเพื่อสลับภาพที่กำลังดู · ลากการ์ดเพื่อสลับตำแหน่ง',
                        'Tap a camera to switch the picture · drag a card to reorder',
                      )}
                </p>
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

        <CameraPlaybackDialog
          open={Boolean(playbackCamera)}
          onOpenChange={(next) => {
            if (!next) setPlaybackCamera(null);
          }}
          cameraId={playbackCamera?.managedId}
          cameraName={playbackCamera?.name ?? ''}
        />
      </div>
    </PageAccessGuard>
  );
}
