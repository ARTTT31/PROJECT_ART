# Flat Apple HIG Baseline (ก่อนเปลี่ยนเป็น Liquid Glass)

> บันทึกค่าเดิมของดีไซน์ก่อนปรับเป็น Apple Liquid Glass (iOS 26) ณ commit `f2af33f`
> หากต้องการย้อนกลับ สามารถดูค่าในเอกสารนี้หรือใช้ `git checkout f2af33f -- <file>` ได้

## 1. หลักการเดิม
- **Surface:** พื้นทึบสีขาว (`#ffffff` / `#1c1c1e` ใน dark mode) ไม่มี `backdrop-filter` บน Dialog, Toast, SegmentedControl, Cards
- **Background:** สีพื้นเรียบ `#f5f5f7` (`#121214` ใน dark mode) ไม่มี ambient radial gradient
- **Borders:** เส้น hairline บาง `border-[var(--hairline)]` (`rgba(0,0,0,0.06)` / `rgba(255,255,255,0.10)`) ไม่มี inner specular highlight
- **Shadows:** การ์ดไม่มีเงา เฉพาะ Dialog/Toast/Popover มี soft shadow
- **Radii:** `apple-lg` (18px) สำหรับ cards/dialogs, `apple-md` (11px) สำหรับ buttons/inputs, `rounded-full` สำหรับ pills/chips

## 2. คลาสเดิมของไฟล์ที่ปรับ

| ไฟล์ | ของเดิม (ก่อนเปลี่ยน) |
|---|---|
| `frontend/src/components/Layout/DashboardLayout.tsx` | `art-app-shell relative overflow-x-hidden bg-[var(--surface-grouped)]` (พื้นเรียบ) |
| `frontend/src/components/Layout/Header.tsx` | `sticky top-0 z-20 border-b border-[var(--hairline)] bg-[var(--apple-nav-bg)] backdrop-blur-2xl` (เต็มความกว้างจอ) + Clock chip `bg-[var(--glass-80)] border-[var(--hairline)] shadow-[0_1px_2px_rgba(0,0,0,0.04)]` |
| `frontend/src/components/Layout/Sidebar.tsx` | `border-r border-[var(--hairline)] bg-[var(--apple-nav-bg)] backdrop-blur-2xl shadow-[4px_0_24px_rgba(0,0,0,0.12)] lg:shadow-none` |
| `frontend/src/components/ui/Dialog.tsx` | `bg-[var(--surface)] rounded-apple-lg ring-1 ring-[var(--hairline)] shadow-[0_32px_80px_rgba(0,0,0,0.14),0_8px_24px_rgba(0,0,0,0.06)]` |
| `frontend/src/components/ui/SegmentedControl.tsx` | Track `bg-[var(--surface-chip)]`, selected thumb `bg-[var(--surface)] text-[var(--ink)] shadow-xs` |
| `frontend/src/components/Toast/ToastProvider.tsx` | `rounded-apple-lg border border-[var(--hairline)] bg-[var(--surface)] p-3.5 shadow-[0_8px_30px_rgba(0,0,0,0.10)]` |
| `frontend/src/components/Camera/CameraWall.tsx` | Prev/Next buttons `bg-black/55 text-white ring-1 ring-white/15 backdrop-blur-sm` |

## 3. วิธี Revert กลับแบบเร็ว

Repo นี้มี git tag **`baseline/flat-apple-hig`** ชี้ไปที่ commit `f2af33f` (สถานะก่อนเปลี่ยนเป็น Liquid Glass ทั้งหมด)

```bash
# 1) คืนไฟล์ที่ถูกแก้ไขกลับไปที่ baseline (flat Apple HIG)
git checkout f2af33f -- \
  DESIGN.md \
  design-system/workspace/MASTER.md \
  frontend/src/app/error.tsx \
  frontend/src/app/globals.css \
  frontend/src/app/layout.tsx \
  frontend/src/app/login/page.tsx \
  frontend/src/app/register/page.tsx \
  frontend/src/app/register/page.test.tsx \
  "frontend/src/app/(main)/admin/loading.tsx" \
  "frontend/src/app/(main)/admin/page.tsx" \
  "frontend/src/app/(main)/audit/loading.tsx" \
  "frontend/src/app/(main)/audit/page.tsx" \
  "frontend/src/app/(main)/camera/page.tsx" \
  "frontend/src/app/(main)/dashboard/page.tsx" \
  "frontend/src/app/(main)/notifications/loading.tsx" \
  "frontend/src/app/(main)/notifications/page.tsx" \
  "frontend/src/app/(main)/profile/loading.tsx" \
  "frontend/src/app/(main)/profile/page.tsx" \
  "frontend/src/app/(main)/profile/page.test.tsx" \
  frontend/src/components/ErrorBoundary.tsx \
  frontend/src/components/Admin/ActiveSessionsCard.tsx \
  frontend/src/components/Admin/FilterDropdown.tsx \
  frontend/src/components/Admin/PageAccessCard.tsx \
  frontend/src/components/Admin/UserListToolbar.tsx \
  frontend/src/components/Admin/UserManagement.tsx \
  frontend/src/components/Admin/UserManagementSkeleton.tsx \
  frontend/src/components/Admin/UserTable.tsx \
  frontend/src/components/Auth/AuthPageShell.tsx \
  frontend/src/components/Auth/AuthTransitionOverlay.tsx \
  frontend/src/components/Camera/CameraPicker.tsx \
  frontend/src/components/Camera/CameraTile.tsx \
  frontend/src/components/Camera/CameraWall.tsx \
  frontend/src/components/Layout/CommandPalette.tsx \
  frontend/src/components/Layout/DashboardLayout.tsx \
  frontend/src/components/Layout/Header.tsx \
  frontend/src/components/Layout/NotificationBell.tsx \
  frontend/src/components/Layout/OfflineBanner.tsx \
  frontend/src/components/Layout/Sidebar.tsx \
  frontend/src/components/Layout/notifications/NotificationPanel.tsx \
  frontend/src/components/Layout/notifications/notificationMeta.tsx \
  frontend/src/components/PWA/PwaInstallPrompt.tsx \
  frontend/src/components/Profile/CompanyHolidayCard.tsx \
  frontend/src/components/Profile/ExternalNotificationCard.tsx \
  frontend/src/components/Profile/MainMenuCard.tsx \
  frontend/src/components/Profile/ProfileHero.tsx \
  frontend/src/components/Profile/QuickLinksCard.tsx \
  frontend/src/components/Profile/SectionCard.tsx \
  frontend/src/components/Profile/ThemeCard.tsx \
  frontend/src/components/Toast/ToastProvider.tsx \
  frontend/src/components/Widgets/WidgetSizeToggle.tsx \
  frontend/src/components/Widgets/weather/CitySelector.tsx \
  frontend/src/components/ui/DatePicker.tsx \
  frontend/src/components/ui/DateRangePicker.tsx \
  frontend/src/components/ui/Dialog.tsx \
  frontend/src/components/ui/SegmentedControl.tsx \
  frontend/src/components/ui/Select.tsx \
  frontend/src/components/ui/Switch.tsx \
  frontend/src/context/ThemeContext.tsx \
  frontend/src/lib/i18n/messages.ts \
  frontend/src/styles/auth.css

# 2) ลบไฟล์ใหม่ที่เพิ่มเข้ามาเฉพาะ Liquid Glass (ถ้าต้องการย้อนกลับทั้งหมด)
rm -f \
  frontend/src/components/Auth/AuthThemeToggle.tsx \
  frontend/src/components/Layout/MobileTabBar.tsx
```

> หมายเหตุ: สามารถใช้ `git diff baseline/flat-apple-hig..HEAD --stat` เพื่อตรวจรายการไฟล์ที่เปลี่ยนทั้งหมดจาก baseline ได้ตลอดเวลา
