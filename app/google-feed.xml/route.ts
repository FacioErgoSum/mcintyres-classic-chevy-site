import { createHash } from 'node:crypto';
import { allParts, shareImage, type Part } from '@/lib/catalog';
import { siteUrl } from '@/lib/site';

// /google-feed.xml: the product feed Google Merchant Center fetches every day
// (Products > Add products > from a file > scheduled fetch). It lists every
// Tri-Five part the site sells, with its price, stock and photos.
//
// shipping_label picks the matching shipping rate set up in Merchant Center
// (Settings > Shipping and returns). Keep these names and those rates in step
// with lib/shipping.ts:
//   ground   = $35 first part        oversize = $85 long box
//   freight  = truck, by state zone  mcintyre = $25 (Dad's parts, no packing fee)
export const revalidate = 3600;

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');

function shippingLabelFor(p: Part): 'ground' | 'oversize' | 'freight' | 'mcintyre' {
  if (p.mcintyreMade) return 'mcintyre';
  if (p.freight) return 'freight';
  if (p.long) return 'oversize';
  return 'ground';
}

// Google allows ids up to 50 characters. Long handles keep their start plus a
// short hash of the whole handle, so each part's id never changes between fetches.
function feedId(handle: string): string {
  if (handle.length <= 50) return handle;
  return `${handle.slice(0, 41).replace(/-+$/, '')}-${createHash('sha1').update(handle).digest('hex').slice(0, 8)}`;
}

function item(p: Part, site: string): string {
  const abs = (u: string) => (u.startsWith('/') ? `${site}${u}` : u);
  const main = shareImage(p);
  if (!main) return ''; // Google won't list a product without a photo
  const extra = p.images.slice(1, 11).map((i) => abs(i.large));
  const title = (p.mcintyreMade ? `${p.name} - McIntyre's` : p.title).slice(0, 150);
  const description = (p.description || p.name).slice(0, 5000);
  const tags = [
    `<g:id>${esc(feedId(p.handle))}</g:id>`,
    `<g:title>${esc(title)}</g:title>`,
    `<g:description>${esc(description)}</g:description>`,
    `<g:link>${esc(`${site}/parts/${p.handle}`)}</g:link>`,
    `<g:image_link>${esc(abs(main))}</g:image_link>`,
    ...extra.map((u) => `<g:additional_image_link>${esc(u)}</g:additional_image_link>`),
    `<g:price>${p.price.toFixed(2)} USD</g:price>`,
    `<g:availability>${p.stock.status === 'out' ? 'out_of_stock' : 'in_stock'}</g:availability>`,
    `<g:condition>new</g:condition>`,
    `<g:brand>${p.mcintyreMade ? 'McIntyre&apos;s' : 'Golden Star'}</g:brand>`,
    p.partNumber ? `<g:mpn>${esc(p.partNumber)}</g:mpn>` : '',
    `<g:identifier_exists>${p.partNumber ? 'yes' : 'no'}</g:identifier_exists>`,
    `<g:shipping_label>${shippingLabelFor(p)}</g:shipping_label>`,
    `<g:product_type>Tri-Five Chevy Parts</g:product_type>`,
  ].filter(Boolean);
  return `<item>${tags.join('')}</item>`;
}

export async function GET() {
  const site = siteUrl();
  // Complete bodies are quote-only (freight priced per address), so they can't be bought on Google.
  const parts = (await allParts()).filter((p) => !p.quoteOnly && p.price > 0);
  const xml =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0"><channel>` +
    `<title>McIntyre&apos;s Classic Chevy</title><link>${site}</link>` +
    `<description>Tri-Five Chevy parts</description>` +
    parts.map((p) => item(p, site)).join('\n') +
    `</channel></rss>`;
  return new Response(xml, { headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' } });
}
