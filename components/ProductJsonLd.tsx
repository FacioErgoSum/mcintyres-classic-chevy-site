import type { Part } from '@/lib/catalog';
import { shareImage } from '@/lib/catalog';
import { siteUrl } from '@/lib/site';
import { RETURN_DAYS } from '@/lib/policy';

// Product structured data (schema.org JSON-LD) that Google reads from each part page,
// so Merchant Center and Google Shopping can show the part with its price and stock.
// The brand + part number (mpn) are what let Google group a part with the same part
// sold by other stores.
export default function ProductJsonLd({ part }: { part: Part }) {
  const site = siteUrl();
  const abs = (u: string) => (u.startsWith('/') ? `${site}${u}` : u);
  const first = shareImage(part);
  const images = [...new Set([first, ...part.images.map((p) => p.large)].filter(Boolean).map((u) => abs(u as string)))];
  const url = `${site}/parts/${part.handle}`;

  const data = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: part.mcintyreMade ? part.name : part.title,
    description: (part.description || part.name).slice(0, 5000),
    url,
    image: images,
    sku: part.partNumber || part.handle,
    ...(part.partNumber ? { mpn: part.partNumber } : {}),
    brand: { '@type': 'Brand', name: part.mcintyreMade ? 'McIntyre’s' : 'Golden Star' },
    offers: {
      '@type': 'Offer',
      url,
      price: part.price.toFixed(2),
      priceCurrency: 'USD',
      itemCondition: 'https://schema.org/NewCondition',
      availability: part.stock.status === 'out' ? 'https://schema.org/OutOfStock' : 'https://schema.org/InStock',
      seller: { '@type': 'Organization', name: 'McIntyre’s Classic Chevy' },
      hasMerchantReturnPolicy: {
        '@type': 'MerchantReturnPolicy',
        applicableCountry: 'US',
        returnPolicyCategory: 'https://schema.org/MerchantReturnFiniteReturnWindow',
        merchantReturnDays: RETURN_DAYS,
        returnMethod: 'https://schema.org/ReturnByMail',
        returnFees: 'https://schema.org/ReturnFeesCustomerResponsibility',
      },
    },
  };

  return (
    <script
      type="application/ld+json"
      // escape "<" so text in a description can't close the script tag
      dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, '\\u003c') }}
    />
  );
}
