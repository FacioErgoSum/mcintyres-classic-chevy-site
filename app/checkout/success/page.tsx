'use client';
import { useEffect } from 'react';
import Link from 'next/link';
import { cartLines, clearCart } from '@/lib/cart';
import { itemOf, track } from '@/lib/track';

export default function Success() {
  useEffect(() => {
    // Count each paid order once: the cart is emptied right after, so a refresh
    // of this page finds nothing to count.
    const id = new URLSearchParams(location.search).get('session_id');
    const lines = cartLines();
    if (id && lines.length) {
      const send = () => track('purchase', {
        items: lines.reduce((n, l) => n + l.qty, 0),
        value: Math.round(lines.reduce((s, l) => s + l.price * l.qty, 0) * 100) / 100,
        merch: lines.some((l) => l.handle.startsWith('merch:')),
        first: itemOf(lines[0].handle),
      });
      // Umami loads after the page; wait a moment for it.
      if (window.umami) send(); else setTimeout(send, 1500);
    }
    clearCart();
  }, []);
  return (
    <div className="space-y-6">
      <h1>Thank you, your order is in</h1>
      <p className="max-w-[60ch]">Stripe has emailed you a receipt. We’ll order your parts right away and email you tracking when they ship.</p>
      <p className="max-w-[60ch]">Big panels come by truck freight. The driver will call before delivery. Check every panel before you sign, and write any damage on the receipt.</p>
      <p className="max-w-[60ch]">
        Want to see this order and its tracking any time? <Link href="/account">Open your account</Link>, or{' '}
        <Link href="/account/sign-in?next=/account">make one with the same email</Link> you just used and it’ll be there.
      </p>
      <Link href="/" className="btn-plain">Back to the home page</Link>
    </div>
  );
}
