# Camera Adaptive Wall Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make four-camera monitoring inspectable on mobile while allocating uncapped HLS quality to the selected camera.

**Architecture:** Keep the wall’s saved camera membership and ordering unchanged. Extend `CameraTile` with a focused-quality input and render a mobile-only primary/thumbnail composition for four-camera mode, while its existing desktop grid remains the desktop representation.

**Tech Stack:** Next.js 16, React 19, TypeScript, Tailwind CSS v4, Vitest, Testing Library, hls.js.

**Spec:** `docs/superpowers/specs/2026-11-30-camera-adaptive-wall-design.md`

## Global Constraints

- Reuse existing camera components; no new dependency.
- `sm` and larger retains a 2×2 four-camera wall.
- Below `sm`, four-camera mode has one selected primary tile plus three compact thumbnails.
- A selected HLS tile is uncapped; non-selected tiles remain size-capped unless the user enables Sharp.
- Existing one-camera, two-camera, non-HLS, fullscreen, and saved preferences keep their behavior.

## Review Focus

- Four-camera mobile selection must not add or remove a camera from `wallIds`.
- A user-selected Sharp setting must still uncap all visible HLS tiles.
- An unselected HLS thumbnail must remain capped in a four-camera wall.
- The active camera must never be duplicated between primary and thumbnail areas.
- Desktop layout must still render all four tiles in the existing grid.

---

### Task 1: Focused HLS quality contract

**Files:**
- Modify: `frontend/src/components/Camera/CameraTile.tsx`
- Test: `frontend/src/components/Camera/CameraTile.test.tsx`

**Interfaces:**
- Produces: optional `focused?: boolean` prop on `CameraTile`; a compact HLS tile passes `sharp || focused` to `HlsPlayer`.

- [ ] **Step 1: Write failing tests for a selected compact HLS tile and an unselected compact HLS tile**

Assert the selected tile supplies `sharp: true` to `HlsPlayer`, while the unselected tile supplies `sharp: false` when the global Sharp preference is false.

- [ ] **Step 2: Run the component test to verify it fails**

Run: `npm test -- src/components/Camera/CameraTile.test.tsx`
Expected: FAIL because `focused` is not part of `CameraTile` and the player does not receive the selected quality signal.

- [ ] **Step 3: Add the minimal `focused?: boolean` prop and quality calculation**

Only HLS receives the signal. Pass `sharp || (compact && focused)` to the player.

- [ ] **Step 4: Run the component test to verify it passes**

Run: `npm test -- src/components/Camera/CameraTile.test.tsx`
Expected: PASS.

### Task 2: Responsive four-camera composition

**Files:**
- Modify: `frontend/src/app/(main)/camera/page.tsx`
- Modify: `frontend/src/app/(main)/camera/page.test.tsx`

**Interfaces:**
- Consumes: `CameraTile.focused` from Task 1.
- Produces: four-camera mode renders selected member once as mobile primary and all other wall members as mobile thumbnails; each desktop tile has `focused` when it matches `activeCameraId`.

- [ ] **Step 1: Write a failing page test for the selected four-camera quality policy**

Mock four backend cameras, choose four-camera mode, then assert the selected tile has `focused=true` and the other three have `focused=false` without requiring a changed wall membership.

- [ ] **Step 2: Run the page test to verify it fails**

Run: `npm test -- src/app/(main)/camera/page.test.tsx`
Expected: FAIL because the page does not pass focused state and lacks a separate primary/thumbnail composition.

- [ ] **Step 3: Derive primary and thumbnail camera arrays and render responsive four-camera markup**

Use the active wall camera as primary, keep all other wall cameras as compact thumbnails below `sm`, and keep the existing `sm:grid-cols-2` four-tile grid at and above `sm`. Tile taps continue to use `setActiveCameraId`.

- [ ] **Step 4: Run targeted tests and the full frontend suite**

Run: `npm test -- src/components/Camera/CameraTile.test.tsx src/app/(main)/camera/page.test.tsx` and `npm test`
Expected: PASS with no failures.

### Task 3: Type, lint, and visual verification

**Files:**
- Verify only.

- [ ] **Step 1: Run static checks**

Run: `npm run type-check` and `npm run lint`
Expected: both exit 0.

- [ ] **Step 2: Inspect mobile and desktop wall behavior in a browser**

Verify 375px four-camera mode shows one primary tile and three visible thumbnails; verify desktop shows a 2×2 grid; select each thumbnail and confirm it becomes the primary tile.

### Task 4: Per-camera framing and zoom contract

**Files:**
- Modify: `frontend/src/components/Camera/CameraTile.tsx`
- Modify: `frontend/src/components/Camera/HlsPlayer.tsx`
- Test: `frontend/src/components/Camera/CameraTile.test.tsx`

**Interfaces:**
- Produces: `fit`, `zoomed`, and zoom-toggle inputs on `CameraTile`; HLS, images, and iframe media receive a shared fit/zoom transform.

- [ ] Write failing tests proving Fit/Fill and zoom state reaches HLS media.
- [ ] Implement fit, double-tap zoom, and bounded pointer-drag pan without changing HLS quality behavior.
- [ ] Run the camera component test.

### Task 5: Mobile control dock

**Files:**
- Modify: `frontend/src/app/(main)/camera/page.tsx`
- Modify: `frontend/src/app/(main)/camera/page.test.tsx`

**Interfaces:**
- Consumes: framing inputs from Task 4.
- Produces: a mobile-only active-camera dock with view, pause/resume, refresh, Fit/Fill, zoom, and fullscreen controls.

- [ ] Write a failing page test proving Fit/Fill and zoom only affect the active camera.
- [ ] Implement the responsive dock with accessible labels and 44px controls.
- [ ] Run page and component tests, then type-check and lint.

