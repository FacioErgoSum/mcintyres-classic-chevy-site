// Umami events for the shopping funnel (no cookies; see components/Analytics.tsx).
// Safe to call anywhere: does nothing on the server, or if analytics is off.
// Events sent before Umami has loaded wait for it (up to 10 seconds).
type Data = Record<string, string | number | boolean>;
declare global {
  interface Window {
    umami?: { track: (name: string, data?: Data) => void };
  }
}

export function track(name: string, data?: Data) {
  if (typeof window === 'undefined') return;
  let tries = 0;
  const go = () => {
    try {
      if (window.umami) return window.umami.track(name, data);
    } catch {
      return;
    }
    if (++tries < 33) setTimeout(go, 300);
  };
  go();
}

/**
 * Click tracking for links and buttons, including in server components:
 * <Link {...ev('nav-click', { to: '1957' })}>. Umami sends it on click by itself.
 */
export function ev(name: string, data?: Record<string, string | number | boolean | undefined>) {
  const out: Record<string, string> = { 'data-umami-event': name };
  for (const [k, v] of Object.entries(data ?? {})) if (v !== undefined) out[`data-umami-event-${k}`] = String(v);
  return out;
}

/** "merch:resurrection-restorations-1957-chevy:G. Dyed Stone / L" → "resurrection-restorations-1957-chevy" */
export const itemOf = (handle: string) => (handle.startsWith('merch:') ? handle.split(':')[1] : handle);
