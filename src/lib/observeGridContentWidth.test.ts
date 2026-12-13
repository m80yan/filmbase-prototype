/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { observeGridContentWidthPx } from './libraryGridGeometry';

describe('observeGridContentWidthPx', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        private cb: ResizeObserverCallback;
        constructor(cb: ResizeObserverCallback) {
          this.cb = cb;
        }
        observe() {
          this.cb([], this as unknown as ResizeObserver);
        }
        disconnect() {}
      },
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('emits initial content width on subscribe', () => {
    const el = document.createElement('div');
    vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({ width: 936, height: 0 } as DOMRect);

    const seen: number[] = [];
    const stop = observeGridContentWidthPx(el, (w) => seen.push(w), 1);
    expect(seen).toEqual([936]);
    stop();
  });
});