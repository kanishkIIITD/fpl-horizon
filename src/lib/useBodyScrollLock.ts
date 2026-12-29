'use client';

import { useEffect } from 'react';

let activeLocks = 0;
let savedOverflow = '';

/**
 * Locks document body scrolling while `locked` is true.
 * Uses a module-level counter so stacked overlays restore the original
 * overflow only when the final overlay closes or unmounts.
 */
export function useBodyScrollLock(locked: boolean): void {
  useEffect(() => {
    if (!locked || typeof document === 'undefined') return;

    if (activeLocks === 0) {
      savedOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
    }
    activeLocks += 1;

    return () => {
      activeLocks = Math.max(0, activeLocks - 1);
      if (activeLocks === 0) {
        document.body.style.overflow = savedOverflow;
      }
    };
  }, [locked]);
}
