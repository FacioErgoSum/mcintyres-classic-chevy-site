import Script from 'next/script';
import { siteUrl } from '@/lib/site';

// Umami page-view counts. No cookies, no local storage, no personal data, so no
// cookie banner is needed. Set NEXT_PUBLIC_UMAMI_WEBSITE_ID=off to turn it off.
// Only counts visits on the real domain (not localhost or Netlify previews).
export default function Analytics() {
  const id = process.env.NEXT_PUBLIC_UMAMI_WEBSITE_ID || '7bd74d64-7427-4670-af88-d5c9e43ee0ee';
  if (id === 'off') return null;
  const src = process.env.NEXT_PUBLIC_UMAMI_SCRIPT_URL || 'https://cloud.umami.is/script.js';
  const host = new URL(siteUrl()).hostname.replace(/^www\./, '');

  return (
    <>
      {/* Runs before Umami sends anything: skips admin pages and strips private bits from addresses. */}
      <script
        dangerouslySetInnerHTML={{
          __html: `window.umamiBeforeSend=function(t,p){
  function clean(u){
    if(!u)return u;
    try{
      var a=new URL(u,location.origin);
      if(a.origin!==location.origin)return u;
      a.searchParams.delete('session_id');a.searchParams.delete('code');
      a.pathname=a.pathname.replace(/^\\/(wishlist|car|lists)\\/[^/]+/,'/$1/[shared]');
      var s=a.searchParams.toString();
      return /^https?:/.test(u)?a.origin+a.pathname+(s?'?'+s:''):a.pathname+(s?'?'+s:'');
    }catch(e){return u}
  }
  if(p&&p.url&&/^\\/(admin|review)(\\/|\\?|$)/.test(p.url))return false;
  if(p){p.url=clean(p.url);p.referrer=clean(p.referrer);}
  return p;
};`,
        }}
      />
      <Script
        src={src}
        strategy="afterInteractive"
        data-website-id={id}
        data-domains={`${host},www.${host}`}
        data-before-send="umamiBeforeSend"
        data-do-not-track="true"
      />
    </>
  );
}
