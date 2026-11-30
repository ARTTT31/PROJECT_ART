import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render } from '@testing-library/react';
import type { HlsPlayerState } from './HlsPlayer';
import type { CameraStreamConfig } from '@/types';

/**
 * Regression guard for the bug that made every camera look dead in production:
 * `CameraTile` passed its own reported state back into the player
 * (`enabled={live}`), so a fresh tile started disabled, reported "paused", and
 * never connected. `enabled` must follow the user's intent (`playing`) whether or
 * not the player has managed to report anything yet — and it must not flip back
 * when the player reports "paused", which is exactly the deadlock.
 */

interface PlayerProps {
  src: string;
  enabled: boolean;
  sharp?: boolean;
  fit?: 'fit' | 'fill';
  zoomed?: boolean;
  onStateChange?: (state: HlsPlayerState) => void;
}

const player = vi.hoisted(() => ({ renders: [] as PlayerProps[] }));

vi.mock('./HlsPlayer', () => ({
  default: (props: PlayerProps) => {
    player.renders.push(props);
    return (
      <div data-testid="hls-player" data-src={props.src} data-enabled={String(props.enabled)} />
    );
  },
}));

// Imported after the mock so the tile picks up the stub player.
import CameraTile from './CameraTile';

const CAMERA: CameraStreamConfig = {
  id: 'c1',
  name: 'Main Road',
  location: 'ประตูหน้า',
  url: 'https://camera.example:8888/stream2',
  streamType: 'hls',
  status: 'online',
};

const lastPlayer = () => player.renders[player.renders.length - 1];

beforeEach(() => {
  player.renders = [];
});

describe('CameraTile → HlsPlayer', () => {
  it('enables the player from `playing` before the player reports any state', () => {
    render(<CameraTile camera={CAMERA} playing refreshKey={0} />);

    expect(lastPlayer()?.enabled).toBe(true);
  });

  it('keeps `enabled` true after the player reports "paused" (the deadlock)', () => {
    render(<CameraTile camera={CAMERA} playing refreshKey={0} />);

    act(() => {
      lastPlayer()?.onStateChange?.('paused');
    });

    // `playing` has not changed, so the player must not be told to stay off.
    expect(lastPlayer()?.enabled).toBe(true);
  });

  it('disables the player only when the user paused the stream', () => {
    render(<CameraTile camera={CAMERA} playing={false} refreshKey={0} />);

    expect(lastPlayer()?.enabled).toBe(false);
  });

  it('hands the player the resolved manifest, not the bare path', () => {
    render(<CameraTile camera={CAMERA} playing refreshKey={0} />);

    expect(lastPlayer()?.src).toBe('https://camera.example:8888/stream2/index.m3u8');
  });

  it('keeps the selected compact camera at uncapped quality', () => {
    render(<CameraTile camera={CAMERA} playing refreshKey={0} compact focused />);

    expect(lastPlayer()?.sharp).toBe(true);
  });

  it('keeps an unselected compact camera size-capped by default', () => {
    render(<CameraTile camera={CAMERA} playing refreshKey={0} compact focused={false} />);

    expect(lastPlayer()?.sharp).toBe(false);
  });

  it('passes the selected framing and zoom state to HLS media', () => {
    render(<CameraTile camera={CAMERA} playing refreshKey={0} fit="fill" zoomed />);

    expect(lastPlayer()?.fit).toBe('fill');
    expect(lastPlayer()?.zoomed).toBe(true);
  });
});
