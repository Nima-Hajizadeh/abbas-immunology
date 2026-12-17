import { useEffect } from 'react';

let activeLockCount = 0;
let savedScrollY = 0;
let savedBodyStyles: {
  position: string;
  top: string;
  left: string;
  right: string;
  width: string;
  overflow: string;
  paddingRight: string;
} | null = null;

function lockBodyScroll(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (activeLockCount === 0) {
    const body = document.body;
    const html = document.documentElement;
    savedScrollY = window.scrollY || html.scrollTop || 0;
    const scrollbarGap = window.innerWidth - html.clientWidth;

    savedBodyStyles = {
      position: body.style.position,
      top: body.style.top,
      left: body.style.left,
      right: body.style.right,
      width: body.style.width,
      overflow: body.style.overflow,
      paddingRight: body.style.paddingRight,
    };

    body.style.position = 'fixed';
    body.style.top = `-${savedScrollY}px`;
    body.style.left = '0';
    body.style.right = '0';
    body.style.width = '100%';
    body.style.overflow = 'hidden';
    if (scrollbarGap > 0) {
      body.style.paddingRight = `${scrollbarGap}px`;
    }
    html.setAttribute('data-scroll-locked', 'true');
  }
  activeLockCount += 1;
}

function unlockBodyScroll(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (activeLockCount <= 0) return;
  activeLockCount -= 1;

  if (activeLockCount === 0) {
    const body = document.body;
    const html = document.documentElement;
    const prevBehavior = html.style.scrollBehavior;

    if (savedBodyStyles) {
      body.style.position = savedBodyStyles.position;
      body.style.top = savedBodyStyles.top;
      body.style.left = savedBodyStyles.left;
      body.style.right = savedBodyStyles.right;
      body.style.width = savedBodyStyles.width;
      body.style.overflow = savedBodyStyles.overflow;
      body.style.paddingRight = savedBodyStyles.paddingRight;
      savedBodyStyles = null;
    } else {
      body.style.position = '';
      body.style.top = '';
      body.style.left = '';
      body.style.right = '';
      body.style.width = '';
      body.style.overflow = '';
      body.style.paddingRight = '';
    }

    html.removeAttribute('data-scroll-locked');
    // Suppress smooth scroll momentarily so iOS Safari/Chrome snaps back to exact savedScrollY
    html.style.scrollBehavior = 'auto';
    window.scrollTo(0, savedScrollY);
    window.requestAnimationFrame(() => {
      html.style.scrollBehavior = prevBehavior;
    });
  }
}

/**
 * iOS Safari & Android Chrome battle-tested scroll lock hook with reference counting
 * so overlapping modals/bottom sheets never leak or lose scroll position.
 */
export function useScrollLock(locked: boolean): void {
  useEffect(() => {
    if (!locked) return;
    lockBodyScroll();
    return () => {
      unlockBodyScroll();
    };
  }, [locked]);
}
