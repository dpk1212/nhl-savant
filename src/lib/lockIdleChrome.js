/**
 * Phone chrome that steps aside. On a phone the Sharp Flow pages keep a bar
 * at the top and the menu at the bottom. A few seconds after scrolling
 * stops they slide off so the card has the whole screen, and they come
 * back the moment scrolling starts again.
 *
 * They never leave before the first scroll, at the top of the page, while
 * a sheet is open, or while one of them holds the keyboard focus.
 * Display only. The bars are moved with a transform, so the page does not
 * shift when they go.
 */
import { useEffect } from 'react';

/** How long scrolling has to be still before the bars leave. */
export const LOCK_IDLE_MS = 2500;
/** Above this the page is at its top and the bars stay. */
export const LOCK_IDLE_MIN_Y = 64;
/** The top bar's height: the strip under it is pinned when it sits here. */
export const LOCK_NAV_PX = 48;

const BARS = '.sf-nav-lock, .sf-lock-sticky, .sf-lock-tabbar';

/**
 * What to hide once scrolling has been still for LOCK_IDLE_MS.
 *   null    nothing: keep the bars
 *   'bars'  the top bar and the bottom menu
 *   'full'  those and the strip pinned under the top bar
 */
export function idleChromeState({
  y = 0,
  sheetOpen = false,
  barFocused = false,
  stripTop = null,
} = {}) {
  if (!(Number(y) > LOCK_IDLE_MIN_Y)) return null;
  if (sheetOpen || barFocused) return null;
  const pinned = Number.isFinite(stripTop) && stripTop <= LOCK_NAV_PX + 1;
  return pinned ? 'full' : 'bars';
}

function show() {
  delete document.documentElement.dataset.lockidle;
}

function readState() {
  const root = document.documentElement;
  const strip = document.querySelector('.sf-lock-sticky');
  const active = document.activeElement;
  return idleChromeState({
    y: window.scrollY || 0,
    // A sheet over the page, or the top bar's own menu or sign-in.
    sheetOpen: !!root.dataset.locksheet
      || !!document.querySelector('.sf-locked-modal, .sf-locked-pop, .sf-model-sheet, .sf-nav-lock[data-open="1"]'),
    barFocused: !!(active && active !== document.body && active.closest?.(BARS)),
    stripTop: strip ? strip.getBoundingClientRect().top : null,
  });
}

export function useLockIdleChrome(enabled) {
  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return undefined;
    let timer = 0;
    const settle = () => {
      const next = readState();
      if (next) document.documentElement.dataset.lockidle = next;
      else show();
    };
    const wake = () => {
      show();
      window.clearTimeout(timer);
      timer = window.setTimeout(settle, LOCK_IDLE_MS);
    };
    // Focus moving into a bar brings them back and holds them.
    const onFocus = (e) => {
      if (e.target?.closest?.(BARS)) {
        show();
        window.clearTimeout(timer);
      }
    };
    window.addEventListener('scroll', wake, { passive: true });
    // A drag or a wheel turn at the very end of the page moves nothing, so
    // listen for the gesture as well as the scroll it usually causes.
    window.addEventListener('touchmove', wake, { passive: true });
    window.addEventListener('wheel', wake, { passive: true });
    window.addEventListener('resize', wake);
    document.addEventListener('focusin', onFocus);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('scroll', wake);
      window.removeEventListener('touchmove', wake);
      window.removeEventListener('wheel', wake);
      window.removeEventListener('resize', wake);
      document.removeEventListener('focusin', onFocus);
      show();
    };
  }, [enabled]);
}
