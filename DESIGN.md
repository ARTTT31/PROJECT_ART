# Design System

## Visual Direction

Workspace uses an **Apple Liquid Glass (iOS 26)** direction built on top of Apple Human Interface Guidelines: translucent layered chrome, subtle specular inner highlights, vibrant `saturate(180%)` backdrop blur over a soft accent-tinted ambient backdrop, and high-contrast ink. All design decisions remain governed by `design-system/workspace/MASTER.md` and CSS custom properties in `frontend/src/app/globals.css`.

> **Revert note:** The previous flat Apple HIG baseline (commit `f2af33f`) is recorded in [`docs/design/flat-apple-hig-baseline.md`](docs/design/flat-apple-hig-baseline.md).

### Liquid Glass Classes (`globals.css`)
- `.liquid-glass-floating` — floating chrome (Header capsule, Sidebar, MobileTabBar, Dialog, CommandPalette, Toast, OfflineBanner, PwaInstallPrompt, AuthTransitionOverlay, auth `.login-shell`, `error.tsx`, `ErrorBoundary`) with translucent frosted fill (`68%` light / `70%` dark), `backdrop-filter: blur(26px) saturate(195%) brightness(1.04)`, shared chromatic specular rim (`--liquid-glass-rim-gradient`), pointer-tracked radial sheen (`LiquidGlassEffects.tsx`), and ambient elevation shadow.
- `.liquid-glass-popover` — floating dropdown menus & panels (`NotificationPanel` portaled to `body`, `FilterDropdown` portaled to `body`, `Select`, `DatePicker`, `DateRangePicker`, `CitySelector`) using `--liquid-glass-popover-bg` (`80%` light / `84%` dark) so content bleeds through softly while text stays crisp.
- `.liquid-glass-pill` — compact pills, header toolbar controls, segmented & tab active thumbs, `PullToRefresh` indicator, `WidgetSizeToggle` active chip, clock chip, camera toolbar pills, and keyboard badges.
- `.liquid-glass-lens-active` — lifted translucent magnifying lens state shown while drag-scrubbing across `MobileTabBar` or `SegmentedControl`.
- `.liquid-glass-well` — recessed translucent input wells (`CommandPalette`, `UserListToolbar`, `audit` search, `InsetField`), segmented tracks (`profile` tabs, `ExternalNotificationCard`, `CompanyHolidayCard` year switcher, `WidgetSizeToggle`).
- `.liquid-glass-refract` — progressive Chromium SVG edge-only convex lens refraction + subtle RGB chromatic dispersion (`#liquid-glass-refract` generated via offscreen canvas in `LiquidGlassEffects.tsx`, enabled only when `data-liquid-refract="ready"`), applied to `Header`, `MobileTabBar`, `Sidebar`, `Dialog`, `Toast`, `NotificationPanel`, and auth `.login-shell`.
- `.liquid-glass-surface` — subtle translucent surface for hero banners and secondary panels (`dashboard` hero, `ProfileHero`, `camera` list/empty state, `UserListToolbar`, `audit` header) with `border: 0` so `::before` draws one flush rim.
- `.liquid-scroll-edge-top` / `.liquid-scroll-edge-bottom` — masked progressive blur scroll-edge strips (`backdrop-filter: blur(14px)` fading smoothly via `mask-image`) so content softens beneath floating bars. `DashboardLayout` renders them once at the viewport top and bottom (below the tab bar on mobile).
- `.ios-context-menu` — long-press / right-click menu panel (Liquid Glass popover, 18px radius, `min-w-[200px]`) that scales in from the press point (180ms). Built by the `useIosContextMenu` hook in `components/ui/IosContextMenu.tsx`: renders through a portal, adds no wrapper DOM, lifts the first item into focus, closes on Escape / scroll / resize / backdrop press, and keeps native menus on inputs. Used on dashboard widget cards, notification rows and quick links.
- `.art-shell-stage` — subtle iOS sheet depth push-back (`scale(0.978)`) on non-fixed page content whenever a Radix dialog is open (disabled under `prefers-reduced-motion: reduce`).
- `.ios-grouped-list` / `.ios-grouped-row` / `.ios-squircle-icon` — iOS inset grouped settings primitives used across `profile` (`MainMenuCard`, `QuickLinksCard`, `SectionCard`, `ThemeCard`, `ExternalNotificationCard`, `CompanyHolidayCard`), `admin`, `audit`, `notifications`, and loading skeletons.
- **iOS Navigation & Gestures:** `Header` stays a unified floating capsule and collapses its compact title until `pageTitle.collapsed` or scrolled (below `xl`, i.e. iPad and phone, the compact title stays hidden at the top like iOS so the large title is the only title until the page scrolls); page changes slide in from the right for a deeper route and from the left when going back (`data-nav` from `utils/navDirection.ts`, 280ms standard curve); `MobileTabBar` supports drag-to-scrub lens physics with `hapticTap()`, minimizes on scroll down, and lifts above the software keyboard by the `visualViewport` inset instead of hiding; `Dialog` bottom sheets lift by the same `--keyboard-inset`; `SegmentedControl` supports live drag-to-scrub; `Sidebar` supports mobile swipe-left-to-dismiss and a sliding glass active indicator; unread rows in `/notifications` support swipe-right-to-mark-read; long-press opens the iOS context menu on widget cards, notification rows and quick links; and `globals.css` enables progressive `@view-transition { navigation: auto; }` under `prefers-reduced-motion: no-preference`.
- Always keep `@media (prefers-reduced-transparency: reduce)` falling back to solid `--surface` and hiding pseudo-element rims, scroll-edge blurs, and ambient tint.

## Color

Colours are declared once as CSS custom properties in `frontend/src/app/globals.css` and consumed through arbitrary Tailwind values (`bg-[var(--surface)]`, `text-[var(--ink-muted)]`, `bg-[var(--accent)]`). Do not hard-code a light-mode hex in a component: it would stay light in dark mode and ignore the accent the user picked.

- Accent: `--accent` (`#0066cc`, Apple Action Blue by default) — primary actions, active states, focus rings. `--accent-hover` is the hover tone, `--accent-text` is the accent used as text (brightened automatically in dark mode).
- Ink: `--ink` `#1d1d1f` — body text and headings. The lower-emphasis steps are contrast-tested, not decorative: `--ink-secondary` `#475569` (7.5:1), `--ink-muted` `#5f5f64` (6.3:1) and `--ink-tertiary` `#6e6e73` (5.0:1 on white, 4.7:1 on `--surface-grouped`) all clear WCAG AA at any text size. `--ink-faint` `#86868b` (3.6:1) is for icons and dividers only — never for copy.
- Surfaces: `--surface` `#ffffff` for cards and widgets, `--surface-grouped` `#f5f5f7` for the page background, plus `--surface-subtle`, `--surface-chip` and the `--glass-*` translucent fills.
- Hairlines: `--hairline`, `--hairline-soft`, `--hairline-strong` (they flip from black-alpha to white-alpha in dark mode).
- Colour swatches use `--swatch-edge` for their outline: a hairline is enough on white, but a dark preset needs a stronger edge on a dark page.
- State colors: `--success` `#34c759`, `--danger` `#ff3b30`, `--warning` `#ff9500`, each with a `*-ink` text tone and a `*-soft` fill.

## Theme (light / dark + accent)

The user picks a mode and an accent in **โปรไฟล์ → ทางลัด & ปรับแต่งเมนู → ธีมและการแสดงผล**. The card writes `data-theme="light|dark"` and `data-accent="…"` on `<html>`; `globals.css` reacts to both. A pre-paint script in `app/layout.tsx` applies the saved choice before the first paint, so a dark reload never flashes white.

- Modes: `system` (follows `prefers-color-scheme`), `light`, `dark`. Default is `system`.
- Ambient Glass backdrop (`data-ambient="off|subtle|vivid"`, default `subtle`): 3-level segmented selector in `ThemeCard` (and cycle button on auth pages) that layers `--liquid-ambient-subtle` or `--liquid-ambient-vivid` behind surfaces so Liquid Glass has color and depth to refract.
- Widget card surface (`data-card-surface="solid|glass"`, default `solid`): segmented selector in `ThemeCard` labeled ผิวการ์ดวิดเจ็ต. `glass` turns dashboard widget cards translucent with a frosted surface and hairline highlight, scoped to `[data-widget-grid]` widget roots; `solid` keeps the flat hairline card.
- Accents: ฟ้า (default), ทะเล, ฟ้าคราม, เขียว, อำพัน, ส้ม, แดง, ชมพู, ม่วง, คราม, เทาเงิน, ดำเทา. Every accent keeps WCAG AA contrast with white button text; the picker shows all twelve as name chips (a square colour bar beside the name, ring on the selected one) in a 3/4/6-column grid.
- The choice is stored per browser (`localStorage: art_theme_settings`) — it is a display preference, not workspace data.
- Semantic colour tokens (`--surface*`, `--ink*`, `--danger*`, `--warning*`, `--success*`, `--info*`, `--accent*`) handle both light/dark themes and all twelve accents in `globals.css`; avoid Tailwind palette utilities (`bg-emerald-50`, `text-slate-500`, `dark:`) in components.
- New components must use the tokens above; a hard-coded hex is a bug because it breaks both dark mode and accent switching.

## Typography

Font stack: `-apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", Inter` first for Latin, with **Anuphan** as the Thai fallback (SF Pro has no Thai glyphs). Anuphan stays primary for Thai script.

Rules: sentence case only; `text-wrap: balance` for headings; max 75ch line length for body.

## Surfaces, Depth & Shape

- Base content cards stay flat with hairline borders (`border-[var(--hairline)]`) — no decorative card shadows and no hover lift.
- Floating chrome (Header, Sidebar, MobileTabBar, Dialog, SweetAlert, CommandPalette, popovers, dropdowns, banners, toasts) uses Liquid Glass (`liquid-glass-floating` / `liquid-glass-popover` / `liquid-glass-pill`) with specular highlights and elevation shadows so floating layers separate cleanly from scrolling content.
- Decorative gradients are avoided on data cards; the only ambient tint is the opt-in `--liquid-ambient-backdrop` (`data-ambient="true"`).
- Glass widget cards exist only when the user opts into the glass card surface. Touch devices drop the fixed film-grain layer (`@media (pointer: coarse)`), and WebKit/Gecko get a static bezel fallback (`data-glass-fallback="static"`) because the SVG `backdrop-filter` refraction is Chromium-only.
- Exactly one drop-shadow exists for product imagery: `3px 5px 30px 0 rgba(0, 0, 0, 0.22)` (`shadow-apple-product`).
- Radius scale: `none` 0 / `apple-xs` 5px / `apple-sm` 8px / `apple-md` 11px / `apple-widget` 14px / `apple-lg` 18px / `rounded-full` pill. Floating glass chrome uses squircle capsules (`22px`–`28px` / `rounded-full`).
- Buttons default to a pill through `@layer base`, so a card-shaped button just writes its own radius class (`rounded-apple-md`) instead of forcing `!`.
- Active/press state is `scale(0.95)` on buttons — no hover lift.

## Buttons

All product buttons follow the HIG specifications:

- Radius: 11px (`apple-md`) for standard and icon buttons; `rounded-full` for pills and chips.
- Hover: Subtle background shift to `#0071e3` — no shadow or lift.
- Active: `active:scale-[0.95]` for a springy native feel.
- Primary buttons use solid `#0066cc`.
- Icon-only controls must include an `aria-label` and a visible focus ring.
- Touch targets: 24×24 px is the floor for every control (WCAG 2.5.8, AA). The 44×44 Apple HIG size is applied only on coarse pointers (touch) through the `@media (pointer: coarse)` rule in `globals.css`; forcing it on desktop turned compact widget chips into 44px blocks.

## Iconography & Brand Logos

Workspace maintains strict iconography standards split between general UI controls and third-party brand logos:

1. **System & UI Icons (`lucide-react`)**:
   - Primary icon set for all interface actions, status markers, navigation, and controls.
   - Example: `import { Search, ChevronDown, Check, Settings, Trash2 } from 'lucide-react';`
   - Stroke width is centralized in `globals.css` (`svg.lucide { stroke-width: 1.75 }`). Avoid hardcoding `strokeWidth` inline.

2. **Brand, Social & Tech Logos (`@icons-pack/react-simple-icons`)**:
   - Official logos for third-party services, social networks, and technologies (Google, GitHub, Line, Facebook, Apple, Microsoft, etc.).
   - Example: `import { SiGoogle, SiGithub, SiLine, SiFacebook } from '@icons-pack/react-simple-icons';`
   - Never create makeshift custom SVGs or low-res images for external brand logos.

3. **Accessibility & Best Practices**:
   - Decorative icons beside text: specify `aria-hidden="true"`.
   - Standalone icon buttons: MUST provide an accessible name via `aria-label` and have an `active:scale-[0.95]` press state.

## Dialogs (Radix UI)

All modal dialogs use `components/ui/Dialog.tsx`, wrapping Radix UI `@radix-ui/react-dialog` with HIG styles.

Dialog rules:
- Mobile renders as an iOS bottom sheet (`rounded-t-[28px]`) with a swipe-down-to-close grabber; desktop (`sm+`) uses a centered squircle (`rounded-[24px]`).
- The close button (X) is built in.
- Both the overlay (`backdrop-blur-md`) and the dialog surface (`.liquid-glass-floating`) use Liquid Glass with a solid `--surface` fallback under `prefers-reduced-transparency: reduce`.

## Notifications, Alerts, Toasts, and Modals

- In-app toasts: use the `useToast()` hook from `components/Toast/ToastProvider`.
- Confirm / alert dialogs: use the wrappers in `frontend/src/utils/sweetalert.ts`.
- Confirm buttons match primary button styling (`#0066cc`).

## Drag and Drop (dnd-kit)

Widget reordering on the dashboard uses `@dnd-kit/core` and `@dnd-kit/sortable`. Sensor configuration uses `PointerSensor` with a minimum activation distance to prevent accidental drags on click. 

## Authentication (AuthProvider)

Session management is centralized in `components/Auth/AuthProvider.tsx`.

## iOS PWA chrome

- **Icons:** `app/manifest.ts` serves `any`, `maskable` (`&safe=1`) and `monochrome` 192/512 icons from `/branding-icon`, versioned by the workspace name and logo. iOS 18 derives its dark and tinted home-screen icons from the regular icon itself; the manifest cannot carry separate dark artwork, and the monochrome entry serves themed icons on Android/Chrome.
- **Launch images (splash screens):** `app/layout.tsx` builds `appleWebApp.startupImage` links from `src/lib/pwa/splash-devices.json` (25 iPhone/iPad sizes in both orientations × light and dark). `scripts/generate-splash.mjs` (`npm run generate:splash`) draws `public/splash/{light,dark}-{w}x{h}.png` from `public/workspace-mark.svg` with the page background colour (`#f5f5f7` / `#121214`) and centred mark. Re-run it when the bundled mark or background changes.

## Motion

- iOS curves live as tokens in `:root`: `--ease-ios-standard` `cubic-bezier(0.32, 0.72, 0, 1)` (sheets, push/pop page transitions, header width), `--ease-ios-bounce` `cubic-bezier(0.34, 1.56, 0.64, 1)` (tab thumb, icon pop), `--dur-ios-nav: 280ms`, `--dur-ios-sheet: 360ms`. Older `--ease-apple` (`cubic-bezier(0.25, 0.1, 0.25, 1)`) stays for colour/filter fades; `--ease-apple-spring` for glass transforms.
- Always provide `prefers-reduced-motion` alternatives.


## UI/UX Pro Max Intelligence (uupm.cc)

The workspace integrates **UI/UX Pro Max** (`.agents/skills/ui-ux-pro-max/`) for automated design intelligence, accessibility audits, and UI reference patterns.

Before writing or refactoring any UI component, AI agents should query the local database:
```bash
# General search syntax:
py .agents/skills/ui-ux-pro-max/scripts/search.py "<query>" --domain <domain>

# Examples:
py .agents/skills/ui-ux-pro-max/scripts/search.py "minimalism" --domain style
py .agents/skills/ui-ux-pro-max/scripts/search.py "accessible button focus ring" --domain icons
py .agents/skills/ui-ux-pro-max/scripts/search.py "react" --domain stack
```

Key rules enforced alongside UI/UX Pro Max:
1. Always maintain token consistency with `design-system/workspace/MASTER.md` and `frontend/src/app/globals.css`.
2. Do not introduce decorative gradients or heavy drop shadows outside the defined Apple HIG tokens.
3. Keep layout responsive, accessible (WCAG AA), and tested in both Light and Dark modes.
