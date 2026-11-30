# Camera Adaptive Wall — Design

## Intent

Make four-camera monitoring useful on a phone without making every stream consume full-resolution bandwidth. The selected camera should be the picture a person can inspect; the other cameras preserve situational awareness.

## Goals

- In four-camera mode below the `sm` breakpoint, show the selected camera as a large 16:9 primary tile and the remaining wall cameras as three compact thumbnails.
- Preserve the current 2×2 wall for `sm` and larger displays, and preserve the existing one- and two-camera modes.
- Promote the selected camera to an uncapped HLS rendition in multi-camera mode while the other tiles remain capped to their rendered size.
- Keep the user’s explicit **Sharp** choice meaningful: when enabled, every visible camera stays uncapped.
- Let a thumbnail tap select/promote that camera without changing its wall membership.

## Non-goals

- Changing MediaMTX encoding ladders, bitrate settings, or end-to-end latency.
- Adding a network-speed detector or a per-camera quality picker.
- Replacing the existing camera picker, fullscreen behaviour, or saved view preference format.

## Constraints

- Use existing `CameraTile`, `HlsPlayer`, Tailwind v4 tokens, and `lucide-react`.
- Existing desktop grid and all camera stream types must retain their current behaviour.
- Mobile controls must remain keyboard accessible; thumbnail selection is a button-like action with its current focus semantics.

## Approaches considered

1. Keep a 2×2 grid on every viewport and only alter bitrate. This saves some data but leaves each mobile picture too small to inspect.
2. Make the selected camera primary on mobile and retain contextual thumbnails. **Chosen:** it materially improves inspection while preserving all four feeds.
3. Switch mobile users into one-camera mode automatically. This gives a large image but hides the overview and makes mode selection unpredictable.

## Design

For `viewCount === 4`, the wall renders a mobile-only primary tile followed by the three other wall members as compact tiles. At `sm` and above it renders the current four compact tiles as a 2×2 grid. The tile the user selects is derived from `activeCameraId`; selection changes visual focus and HLS quality policy but not stream membership or order.

`CameraTile` receives a focused-quality signal. In a multi-camera wall, it passes `sharp` to `HlsPlayer` when either the user chose Sharp for all tiles or the tile is the active camera. The player therefore keeps `capLevelToPlayerSize` for background thumbnails and removes that cap for the primary/selected stream. Snapshot, MJPEG, iframe, and simulated cameras remain unaffected.

## Follow-up: mobile controls and image framing

### Goals

- Put the active-camera controls directly below the video wall on mobile: switch 1/2/4-camera view, pause/resume, refresh, Fit/Fill, zoom, and fullscreen.
- Give every camera its own in-session Fit/Fill and zoom state so inspecting one feed does not alter another.
- Support double-tap to toggle zoom and drag to pan a zoomed image; buttons remain the keyboard-accessible alternative.

### Design

Below `sm`, a two-row dock uses six 44px minimum buttons with 8px gaps. The fullscreen control follows the existing constraint and is disabled outside one-camera view. Fit uses `object-contain`; Fill uses `object-cover`; zoom applies a bounded 2× transform and resets pan when it is turned off. The same framing transform applies to HLS, snapshot, MJPEG, and iframe streams. Desktop retains the existing on-picture controls.

