'use client';

import { useState, type Dispatch, type SetStateAction } from 'react';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { fetchWithAuth } from '@/lib/api/fetchWithAuth';
import { showToast } from '@/utils/sweetalert';
import {
  mapManagedCamera,
  parseMaskedHost,
  RTSP_PRESET_PATHS,
  type BackendUserCamera,
  type DialogStreamMode,
  type ProbeResult,
  type RtspPreset,
} from '@/lib/camera/helpers';
import type { CameraStreamConfig, CameraStreamType } from '@/types';

interface UseCameraFormOptions {
  streams: CameraStreamConfig[];
  setStreams: Dispatch<SetStateAction<CameraStreamConfig[]>>;
  setActiveCameraId: Dispatch<SetStateAction<string>>;
  persistStreams: (nextStreams: CameraStreamConfig[]) => Promise<void>;
  resetCameraPlayback: (cameraId: string) => void;
}

export interface UseCameraFormReturn {
  isDialogOpen: boolean;
  setIsDialogOpen: Dispatch<SetStateAction<boolean>>;
  editingCameraId: string | null;
  editingManagedCamera: boolean;
  formName: string;
  setFormName: (value: string) => void;
  formLocation: string;
  setFormLocation: (value: string) => void;
  formUrl: string;
  setFormUrl: (value: string) => void;
  formStreamType: DialogStreamMode;
  setFormStreamType: (value: DialogStreamMode) => void;
  formPreset: RtspPreset;
  formHost: string;
  setFormHost: (value: string) => void;
  formPort: number;
  setFormPort: (value: number) => void;
  formUsername: string;
  setFormUsername: (value: string) => void;
  formPassword: string;
  setFormPassword: (value: string) => void;
  formRtspPath: string;
  setFormRtspPath: (value: string) => void;
  formUseRawRtsp: boolean;
  probeState: ProbeResult | null;
  setProbeState: Dispatch<SetStateAction<ProbeResult | null>>;
  isProbing: boolean;
  formRefreshInterval: number;
  setFormRefreshInterval: (value: number) => void;
  isSaving: boolean;
  openAddDialog: () => void;
  openEditDialog: (cam: CameraStreamConfig) => void;
  handleProbeRtsp: () => Promise<void>;
  handleSaveCamera: (e: React.FormEvent) => Promise<void>;
  /** Select the preset and reset its default path and probe verdict. */
  selectPreset: (preset: RtspPreset) => void;
  /** Toggle between the raw URL field and the separate host/port fields. */
  toggleRawRtsp: () => void;
}

/**
 * Owns the add/edit camera dialog: the form fields, the RTSP connection probe
 * and saving to the backend (managed cameras) or local storage.
 */
export function useCameraForm({
  streams,
  setStreams,
  setActiveCameraId,
  persistStreams,
  resetCameraPlayback,
}: UseCameraFormOptions): UseCameraFormReturn {
  const { tr } = useI18n();
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [editingCameraId, setEditingCameraId] = useState<string | null>(null);
  const [formName, setFormName] = useState('');
  const [formLocation, setFormLocation] = useState('');
  const [formUrl, setFormUrl] = useState('');
  const [formStreamType, setFormStreamType] = useState<DialogStreamMode>('rtsp');
  const [formPreset, setFormPreset] = useState<RtspPreset>('tapo');
  const [formHost, setFormHost] = useState('');
  const [formPort, setFormPort] = useState<number>(554);
  const [formUsername, setFormUsername] = useState('');
  const [formPassword, setFormPassword] = useState('');
  const [formRtspPath, setFormRtspPath] = useState('/stream2');
  const [formUseRawRtsp, setFormUseRawRtsp] = useState(false);
  const [probeState, setProbeState] = useState<ProbeResult | null>(null);
  const [isProbing, setIsProbing] = useState(false);
  const [formRefreshInterval, setFormRefreshInterval] = useState<number>(3);
  const [formFps, setFormFps] = useState<number>(25);
  const [formResolution, setFormResolution] = useState<string>('1280x720');
  const [isSaving, setIsSaving] = useState(false);

  const openAddDialog = () => {
    setEditingCameraId(null);
    setFormName('');
    setFormLocation('');
    setFormUrl('');
    setFormStreamType('rtsp');
    setFormPreset('tapo');
    setFormHost('');
    setFormPort(554);
    setFormUsername('');
    setFormPassword('');
    setFormRtspPath('/stream2');
    setFormUseRawRtsp(false);
    setProbeState(null);
    setFormRefreshInterval(3);
    setFormFps(25);
    setFormResolution('1280x720');
    setIsDialogOpen(true);
  };

  const openEditDialog = (cam: CameraStreamConfig) => {
    if (cam.sharedBy) {
      showToast(
        tr('กล้องที่ถูกแชร์แก้ไขไม่ได้ แสดงข้อมูลทั่วไปเท่านั้น', 'Shared cameras are view only'),
        'info',
      );
      return;
    }
    setEditingCameraId(cam.id);
    setFormName(cam.name);
    setFormLocation(cam.location);
    setProbeState(null);
    setFormRefreshInterval(cam.refreshInterval || 3);
    setFormFps(cam.fps || 25);
    setFormResolution(cam.resolution || '1920x1080');
    if (cam.managedId) {
      const parsed = parseMaskedHost(cam.maskedHost);
      const preset = (cam.preset as RtspPreset | undefined) || 'custom';
      setFormStreamType('rtsp');
      setFormPreset(preset);
      setFormHost(parsed.host);
      setFormPort(parsed.port);
      setFormRtspPath(parsed.path);
      setFormUsername('');
      setFormPassword('');
      setFormUrl('');
      setFormUseRawRtsp(false);
    } else {
      setFormStreamType(cam.streamType);
      setFormUrl(cam.url || '');
      setFormUseRawRtsp(false);
    }
    setIsDialogOpen(true);
  };

  const selectPreset = (preset: RtspPreset) => {
    setFormPreset(preset);
    setFormRtspPath(RTSP_PRESET_PATHS[preset]);
    if (preset !== 'custom') setFormUseRawRtsp(false);
    setProbeState(null);
  };

  const toggleRawRtsp = () => {
    setFormUseRawRtsp((prev) => !prev);
    setProbeState(null);
  };

  const editingTarget = editingCameraId
    ? streams.find((s) => s.id === editingCameraId)
    : undefined;
  const editingManagedCamera = Boolean(editingTarget?.managedId);

  const handleProbeRtsp = async () => {
    if (!formHost.trim() && !formUrl.trim()) {
      showToast(tr('กรุณากรอก Host / DDNS ก่อนทดสอบ', 'Enter Host / DDNS first'), 'warning');
      return;
    }
    setIsProbing(true);
    setProbeState(null);
    try {
      const payload =
        formPreset === 'custom' && formUseRawRtsp && formUrl.trim().startsWith('rtsp')
          ? {
              rtsp_url: formUrl.trim(),
              ...(editingTarget?.managedId ? { camera_id: editingTarget.managedId } : {}),
            }
          : {
              host: formHost.trim(),
              port: formPort || 554,
              username: formUsername,
              password: formPassword,
              path: formRtspPath.trim() || '/stream2',
              ...(editingTarget?.managedId ? { camera_id: editingTarget.managedId } : {}),
            };
      const res = await fetchWithAuth('/api/v1/cameras/probe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const body = await res.json();
      if (!res.ok) {
        setProbeState({
          reachable: false,
          authenticated: false,
          error: body?.detail || tr('ทดสอบไม่สำเร็จ', 'Probe failed'),
        });
        return;
      }
      const probe = body?.data as ProbeResult;
      setProbeState(probe);
      if (probe.resolution) setFormResolution(probe.resolution);
      if (probe.error) {
        showToast(probe.error, 'error');
      } else if (probe.warning) {
        showToast(probe.warning, 'warning');
      } else {
        showToast(tr('เชื่อมต่อกล้องสำเร็จ พร้อมใช้งาน!', 'Camera reachable and ready!'), 'success');
      }
    } catch {
      setProbeState({
        reachable: false,
        authenticated: false,
        error: tr('ไม่สามารถติดต่อเซิร์ฟเวอร์เพื่อทดสอบได้', 'Could not reach server for probe'),
      });
    } finally {
      setIsProbing(false);
    }
  };

  const handleSaveCamera = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formName.trim()) {
      showToast(tr('กรุณาระบุชื่อกล้อง', 'Enter a camera name'), 'warning');
      return;
    }

    setIsSaving(true);
    try {
      if (!editingCameraId && formStreamType === 'rtsp') {
        const payload =
          formPreset === 'custom' && formUseRawRtsp && formUrl.trim().startsWith('rtsp')
            ? {
                name: formName.trim(),
                location: formLocation.trim(),
                preset: formPreset,
                rtsp_url: formUrl.trim(),
                fps: formFps,
              }
            : {
                name: formName.trim(),
                location: formLocation.trim(),
                preset: formPreset,
                host: formHost.trim(),
                port: formPort || 554,
                username: formUsername,
                password: formPassword,
                path: formRtspPath.trim() || '/stream2',
                fps: formFps,
              };
        const res = await fetchWithAuth('/api/v1/cameras', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const body = await res.json();
        if (!res.ok) {
          showToast(body?.detail || tr('เพิ่มกล้องไม่สำเร็จ', 'Failed to add camera'), 'error');
          return;
        }
        const created = mapManagedCamera(body.data.camera as BackendUserCamera);
        const probe = body.data.probe as ProbeResult | undefined;
        setStreams((prev) => [created, ...prev]);
        setActiveCameraId(created.id);
        setIsDialogOpen(false);
        if (probe?.warning) {
          showToast(probe.warning, 'warning');
        } else {
          showToast(tr('เพิ่มกล้อง RTSP สำเร็จ', 'RTSP camera added'), 'success');
        }
        return;
      }

      const safeStreamType: CameraStreamType = formStreamType === 'rtsp' ? 'hls' : formStreamType;
      let updated: CameraStreamConfig[];

      if (editingCameraId) {
        const target = streams.find((s) => s.id === editingCameraId);
        if (target?.managedId) {
          const patchPayload: Record<string, unknown> = {
            name: formName.trim(),
            location: formLocation.trim(),
            preset: formPreset,
            fps: formFps,
          };
          if (formPreset === 'custom' && formUseRawRtsp && formUrl.trim().startsWith('rtsp')) {
            patchPayload.rtsp_url = formUrl.trim();
          } else if (formHost.trim()) {
            patchPayload.host = formHost.trim();
            patchPayload.port = formPort || 554;
            patchPayload.path = formRtspPath.trim() || '/stream2';
            if (formUsername !== '') patchPayload.username = formUsername;
            if (formPassword !== '') patchPayload.password = formPassword;
          }

          const res = await fetchWithAuth(`/api/v1/cameras/${target.managedId}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(patchPayload),
          });
          const body = await res.json().catch(() => ({}));
          if (!res.ok) {
            showToast(
              body?.detail || tr('อัปเดตข้อมูลกล้องไม่สำเร็จ', 'Could not update the camera'),
              'error',
            );
            return;
          }
          const saved = mapManagedCamera(body.data.camera as BackendUserCamera);
          const probe = body.data?.probe as ProbeResult | undefined;
          setStreams((prev) => prev.map((cam) => (cam.id === target.id ? saved : cam)));
          resetCameraPlayback(target.id);
          setIsDialogOpen(false);
          if (probe?.warning) {
            showToast(probe.warning, 'warning');
          } else {
            showToast(tr('อัปเดตข้อมูลกล้องเรียบร้อย', 'Camera updated'), 'success');
          }
          return;
        }

        // Edit a camera that only exists in this browser.
        updated = streams.map((s) =>
          s.id === editingCameraId
            ? {
                ...s,
                name: formName.trim(),
                location: formLocation.trim() || tr('ไม่ระบุตำแหน่ง', 'Location not specified'),
                url: formUrl.trim(),
                streamType: safeStreamType,
                refreshInterval: formRefreshInterval,
                fps: formFps,
                resolution: formResolution,
                status: 'online',
              }
            : s,
        );
        showToast(tr('อัปเดตข้อมูลกล้องสำเร็จ', 'Camera updated'), 'success');
      } else {
        // Add new
        const newCam: CameraStreamConfig = {
          id: `cam-${Date.now()}`,
          name: formName.trim(),
          location: formLocation.trim() || tr('ไม่ระบุตำแหน่ง', 'Location not specified'),
          url: formUrl.trim(),
          streamType: safeStreamType,
          refreshInterval: formRefreshInterval,
          fps: formFps,
          resolution: formResolution,
          status: 'online',
        };
        updated = [...streams, newCam];
        setActiveCameraId(newCam.id);
        showToast(tr('เพิ่มกล้องวงจรปิดใหม่สำเร็จ', 'Camera added'), 'success');
      }

      await persistStreams(updated);
      setIsDialogOpen(false);
    } catch {
      showToast(tr('เกิดข้อผิดพลาดในการบันทึก', 'Could not save the camera'), 'error');
    } finally {
      setIsSaving(false);
    }
  };

  return {
    isDialogOpen,
    setIsDialogOpen,
    editingCameraId,
    editingManagedCamera,
    formName,
    setFormName,
    formLocation,
    setFormLocation,
    formUrl,
    setFormUrl,
    formStreamType,
    setFormStreamType,
    formPreset,
    formHost,
    setFormHost,
    formPort,
    setFormPort,
    formUsername,
    setFormUsername,
    formPassword,
    setFormPassword,
    formRtspPath,
    setFormRtspPath,
    formUseRawRtsp,
    probeState,
    setProbeState,
    isProbing,
    formRefreshInterval,
    setFormRefreshInterval,
    isSaving,
    openAddDialog,
    openEditDialog,
    handleProbeRtsp,
    handleSaveCamera,
    selectPreset,
    toggleRawRtsp,
  };
}
