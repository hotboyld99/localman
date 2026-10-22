import { useCallback } from 'react';
import type { PointerEvent } from 'react';

interface Options {
  size: number;
  min: number;
  max: number;
  onChange(size: number): void;
  /** 'x' resizes with horizontal drags (default), 'y' with vertical ones. */
  axis?: 'x' | 'y';
}

/** Pointer handler for a drag-to-resize handle. Size state lives with the caller. */
export function useResizable({ size, min, max, onChange, axis = 'x' }: Options) {
  return useCallback(
    (e: PointerEvent<HTMLElement>) => {
      const start = axis === 'x' ? e.clientX : e.clientY;
      const onMove = (ev: globalThis.PointerEvent) =>
        onChange(Math.min(max, Math.max(min, size + (axis === 'x' ? ev.clientX : ev.clientY) - start)));
      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    },
    [size, min, max, onChange, axis],
  );
}
