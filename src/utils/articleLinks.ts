import type { MouseEvent } from 'react';

/** Preview links open outside the desktop app; editing links should only start editing. */
export function handleArticleLink(event: MouseEvent<HTMLElement>, preview = true): void {
  const anchor = event.target instanceof Element ? event.target.closest('a[href]') : null;
  if (!(anchor instanceof HTMLAnchorElement)) return;
  event.preventDefault();
  if (preview && ['http:', 'https:', 'mailto:'].includes(anchor.protocol)) {
    window.open(anchor.href, '_blank', 'noopener,noreferrer');
  }
}
