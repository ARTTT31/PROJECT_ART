import Swal from 'sweetalert2';
import { translateText } from '@/lib/i18n/translate';
import { hapticSuccess, hapticTap, hapticWarning } from '@/utils/haptics';

const sweetAlertClasses = {
  popup: 'art-swal-popup',
  title: 'art-swal-title',
  htmlContainer: 'art-swal-html',
  confirmButton: 'art-swal-confirm',
  cancelButton: 'art-swal-cancel',
  denyButton: 'art-swal-deny',
  actions: 'art-swal-actions',
  input: 'art-swal-input',
  loader: 'art-swal-loader',
};

const modalDefaults = {
  buttonsStyling: false,
  customClass: sweetAlertClasses,
};

// Compact semantic glyph used sparingly by status alerts (iOS 26 Liquid Glass
// alerts avoid oversized gradient circles and let title + copy lead).
type AlertIcon = 'success' | 'error' | 'warning' | 'info';

const iconGlyphs: Record<AlertIcon, string> = {
  success: '<path d="M5.5 12.4l4.3 4.3 8.7-9.2" />',
  error: '<path d="M7.2 7.2l9.6 9.6" /><path d="M16.8 7.2l-9.6 9.6" />',
  warning: '<path d="M12 6.9v7.2" /><path d="M12 17.6h.01" />',
  info: '<path d="M12 11.1v7" /><path d="M12 7.2h.01" />',
};

const iconBadge = (type: AlertIcon) => ({
  icon: type,
  iconHtml: `<svg class="art-swal-glyph" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${iconGlyphs[type]}</svg>`,
  customClass: { ...sweetAlertClasses, icon: `art-swal-icon art-swal-icon-${type}` },
});

// Toast notification (iOS Liquid Glass capsule, top-end on desktop / top-center on mobile)
export const showToast = (
  title: string,
  icon: 'success' | 'error' | 'warning' | 'info' = 'success',
) => {
  if (icon === 'success') hapticSuccess();
  else if (icon === 'error' || icon === 'warning') hapticWarning();
  else hapticTap();

  const Toast = Swal.mixin({
    toast: true,
    position: 'top-end',
    showConfirmButton: false,
    showCloseButton: false,
    timer: 2600,
    timerProgressBar: false,
    buttonsStyling: false,
    customClass: {
      popup: 'art-swal-toast',
      title: 'art-swal-toast-title',
      icon: `art-swal-toast-icon art-swal-icon-${icon}`,
    },
    didOpen: (toast) => {
      toast.addEventListener('mouseenter', Swal.stopTimer);
      toast.addEventListener('mouseleave', Swal.resumeTimer);
      toast.addEventListener('click', () => Swal.close());
    },
  });

  return Toast.fire({
    icon,
    iconHtml: `<svg class="art-swal-toast-glyph" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${iconGlyphs[icon]}</svg>`,
    title,
  });
};

// Success alert
export const showSuccess = (title: string, text?: string) => {
  hapticSuccess();
  return Swal.fire({
    ...modalDefaults,
    ...iconBadge('success'),
    title,
    text,
    confirmButtonText: translateText('ตกลง', 'OK'),
  });
};

// Error alert
export const showError = (title: string, text?: string) => {
  hapticWarning();
  return Swal.fire({
    ...modalDefaults,
    ...iconBadge('error'),
    title,
    text,
    confirmButtonText: translateText('ตกลง', 'OK'),
  });
};

// Warning alert
export const showWarning = (title: string, text?: string) => {
  hapticWarning();
  return Swal.fire({
    ...modalDefaults,
    ...iconBadge('warning'),
    title,
    text,
    confirmButtonText: translateText('ตกลง', 'OK'),
  });
};

// Info alert
export const showInfo = (title: string, text?: string) => {
  hapticTap();
  return Swal.fire({
    ...modalDefaults,
    ...iconBadge('info'),
    title,
    text,
    confirmButtonText: translateText('ตกลง', 'OK'),
  });
};

// Confirm dialog — clean iOS 26 alert (no "?" icon, equal-width pill actions)
//
// ``danger`` styles the confirm button with the destructive tint, for actions
// like signing out that leave the current screen.
export const showConfirm = (
  title: string,
  text?: string,
  options: { danger?: boolean } = {},
) => {
  if (options.danger) hapticWarning();
  else hapticTap();

  return Swal.fire({
    ...modalDefaults,
    customClass: options.danger
      ? { ...sweetAlertClasses, confirmButton: 'art-swal-confirm art-swal-danger' }
      : sweetAlertClasses,
    title,
    text,
    showCancelButton: true,
    confirmButtonText: translateText('ยืนยัน', 'Confirm'),
    cancelButtonText: translateText('ยกเลิก', 'Cancel'),
    reverseButtons: true,
  });
};

// Delete confirm — concise iOS 26 destructive alert
export const showDeleteConfirm = (title?: string, text?: string) => {
  hapticWarning();
  return Swal.fire({
    ...modalDefaults,
    customClass: {
      ...sweetAlertClasses,
      confirmButton: 'art-swal-confirm art-swal-danger',
    },
    title: title ?? translateText('ลบรายการนี้?', 'Delete this item?'),
    text:
      text ||
      translateText('ไม่สามารถย้อนกลับได้', 'This action cannot be undone.'),
    showCancelButton: true,
    confirmButtonText: translateText('ลบ', 'Delete'),
    cancelButtonText: translateText('ยกเลิก', 'Cancel'),
    reverseButtons: true,
  });
};

// Force-sign-out confirm — concise iOS 26 destructive alert
export const showRevokeConfirm = (title: string, text?: string) => {
  hapticWarning();
  return Swal.fire({
    ...modalDefaults,
    customClass: {
      ...sweetAlertClasses,
      confirmButton: 'art-swal-confirm art-swal-danger',
    },
    title,
    text,
    showCancelButton: true,
    confirmButtonText: translateText('บังคับออก', 'Sign out'),
    cancelButtonText: translateText('ยกเลิก', 'Cancel'),
    reverseButtons: true,
  });
};

// Loading
export const showLoading = (title?: string) => {
  Swal.fire({
    ...modalDefaults,
    title: title ?? translateText('กำลังโหลด...', 'Loading...'),
    allowOutsideClick: false,
    allowEscapeKey: false,
    didOpen: () => {
      Swal.showLoading();
    },
  });
};

// Close loading
export const closeLoading = () => {
  Swal.close();
};

// Input dialog — clean iOS 26 alert with glass well input
export const showInput = (
  title: string,
  inputPlaceholder: string = '',
  inputValue: string = '',
) => {
  hapticTap();
  return Swal.fire({
    ...modalDefaults,
    title,
    input: 'text',
    inputPlaceholder,
    inputValue,
    showCancelButton: true,
    confirmButtonText: translateText('ตกลง', 'OK'),
    cancelButtonText: translateText('ยกเลิก', 'Cancel'),
    reverseButtons: true,
    inputValidator: (value) => {
      if (!value) {
        return translateText('กรุณากรอกข้อมูล', 'Please enter a value');
      }
    },
  });
};
