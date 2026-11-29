import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { supabaseAdmin } from '@/lib/supabase/server';
import { CAR_COLUMNS, carCover, carFinderHref, carFromRow, carLabel, carName } from '@/lib/cars';
import { birthdayLong, carBirthday } from '@/lib/birthday';
import { siteUrl } from '@/lib/site';
import CarProfile from '@/components/CarProfile';

export const dynamic = 'force-dynamic';
type P = Promise<{ share: string }>;

// A project car someone shared: its photo, birthday and main facts. Read with the
// server's key, and only while the owner has the car's sharing turned on. The
// parts list on the same row stays private unless that's shared too.
async function load(share: string) {
  const db = supabaseAdmin();
  if (!db || !/^[0-9a-f]{32}$/i.test(share)) return null;
  const { data } = await db.from('wishlists').select(`user_id, ${CAR_COLUMNS}`).eq('share_id', share).eq('car_shared', true).maybeSingle();
  const car = data && carFromRow(data);
  if (!car) return null;
  const { data: u } = await db.auth.admin.getUserById(data.user_id);
  const first = (u.user?.user_metadata?.full_name || u.user?.user_metadata?.name || '').toString().trim().split(' ')[0];
  return { car, owner: first || null };
}

export async function generateMetadata({ params }: { params: P }): Promise<Metadata> {
  const c = await load((await params).share);
  if (!c) return { title: 'Car not found', robots: { index: false } };
  const b = carBirthday(c.car.serial);
  const title = c.car.nickname ? `${carName(c.car)}, ${carLabel(c.car)}` : carLabel(c.car);
  const description = b ? `Born ${birthdayLong(b.date)}.` : `${c.owner ? `${c.owner}’s` : 'A'} Tri-Five Chevy.`;
  const image = carCover(c.car);
  return {
    title,
    description,
    robots: { index: false },
    openGraph: { title, description, images: [{ url: image.startsWith('http') ? image : `${siteUrl()}${image}`, alt: title }] },
  };
}

export default async function SharedCar({ params }: { params: P }) {
  const c = await load((await params).share);
  if (!c) notFound();
  return (
    <div className="space-y-6 max-w-2xl">
      {c.owner && <p className="text-lg text-onyx/80">{c.owner}’s car</p>}
      <CarProfile car={c.car} />
      <p className="text-lg">
        Working on a Tri-Five too? <Link href={carFinderHref(c.car)}>Find parts for a ’{String(c.car.year).slice(-2)}</Link>
      </p>
    </div>
  );
}
