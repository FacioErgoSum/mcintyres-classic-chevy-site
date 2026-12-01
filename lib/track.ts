// Umami events for the shopping funnel (no cookies; see components/Analytics.tsx).
// Safe to call anywhere: does nothing on the server, before Umami loads, or if it's off.
type Data = Record<string, string | number | boolean>;
declare global {
  interface Window {
    umami?: { track: (name: string, data?: Data) => void };
  }
}

export function track(name: string, data?: Data) {
  try {
    if (typeof window !== 'undefined') window.umami?.track(name, data);
  } catch {}
}

/** "merch:resurrection-restorations-1957-chevy:G. Dyed Stone / L" → "resurrection-restorations-1957-chevy" */
export const itemOf = (handle: string) => (handle.startsWith('merch:') ? handle.split(':')[1] : handle);
