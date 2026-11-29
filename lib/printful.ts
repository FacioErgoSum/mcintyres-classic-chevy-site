import 'server-only';

// Printful's live shipping rate for printed merch going to an address.
// Returns null when it can't be asked (no PRINTFUL_API_TOKEN, an item without a
// Printful variant id, or Printful not answering); checkout then uses the flat
// fallback in lib/shipping.ts.

const API = 'https://api.printful.com';
const catalogIds = new Map<number, number>(); // sync variant id -> Printful catalog variant id

function headers(token: string) {
  const h: Record<string, string> = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  if (process.env.PRINTFUL_STORE_ID) h['X-PF-Store-Id'] = process.env.PRINTFUL_STORE_ID;
  return h;
}

// The shipping rate API wants Printful's catalog variant id, not our store's sync variant id.
async function catalogVariant(syncId: number, token: string): Promise<number | null> {
  if (catalogIds.has(syncId)) return catalogIds.get(syncId)!;
  const res = await fetch(`${API}/store/variants/${syncId}`, { headers: headers(token), cache: 'no-store', signal: AbortSignal.timeout(6000) });
  if (!res.ok) throw new Error(`variant ${syncId}: HTTP ${res.status}`);
  const j = (await res.json()) as { result?: { variant_id?: number; sync_variant?: { variant_id?: number } } };
  const id = j.result?.sync_variant?.variant_id ?? j.result?.variant_id ?? null;
  if (id) catalogIds.set(syncId, id);
  return id;
}

export async function printfulShippingUsd(
  items: { syncVariantId?: number; qty: number; unit: number }[],
  to: { country: string; state?: string | null; city?: string | null; zip?: string | null; line1?: string | null },
): Promise<number | null> {
  const token = process.env.PRINTFUL_API_TOKEN;
  if (!token || !items.length) return null;
  if (items.some((i) => !i.syncVariantId)) {
    console.error('Printful rate: an item has no Printful sync variant id; using the flat merch rate.');
    return null;
  }
  try {
    const ids = await Promise.all(items.map((i) => catalogVariant(i.syncVariantId!, token)));
    if (ids.some((id) => !id)) return null;
    const country = to.country.toUpperCase();
    const res = await fetch(`${API}/shipping/rates`, {
      method: 'POST',
      headers: headers(token),
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
      body: JSON.stringify({
        recipient: {
          country_code: country,
          // Printful wants a state only for the US, Canada and Australia.
          ...(['US', 'CA', 'AU'].includes(country) && to.state ? { state_code: to.state } : {}),
          ...(to.city ? { city: to.city } : {}),
          ...(to.zip ? { zip: to.zip } : {}),
          ...(to.line1 ? { address1: to.line1 } : {}),
        },
        items: items.map((i, n) => ({ variant_id: ids[n], quantity: i.qty, value: i.unit.toFixed(2) })),
        currency: 'USD',
      }),
    });
    if (!res.ok) throw new Error(`rates: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
    const j = (await res.json()) as { result?: { id: string; rate: string }[] };
    const rates = (j.result || []).map((r) => Number(r.rate)).filter((n) => Number.isFinite(n) && n >= 0);
    if (!rates.length) return null;
    return Math.min(...rates); // cheapest option, which is Printful's standard shipping
  } catch (e) {
    console.error('Printful rate failed; using the flat merch rate:', e instanceof Error ? e.message : e);
    return null;
  }
}
