'use client';
import { useState } from 'react';
import Link from 'next/link';
import { supabaseBrowser } from '@/lib/supabase/client';
import { BODIES, YEARS } from '@/lib/fitment';
import { decodeVin } from '@/lib/vin';
import { carFinderHref, carName, carToRow, type Car } from '@/lib/cars';
import CarProfile from '@/components/CarProfile';
import ShareButtons from '@/components/ShareButtons';

// The car a list is for (optional). Lets the owner add, change or remove it,
// give it a cover photo, and share the car on its own page (/car/<shareId>).
export default function CarCard({ listId, shareId, carShared, car, onChange }: { listId: string; shareId: string; carShared: boolean; car: Car | null; onChange: (c: Car | null) => void }) {
  const [editing, setEditing] = useState(false);
  const [year, setYear] = useState(car?.year ? String(car.year) : '');
  const [body, setBody] = useState(car?.body ?? '');
  const [serial, setSerial] = useState(car?.serial ?? '');
  const [nickname, setNickname] = useState(car?.nickname ?? '');
  const [error, setError] = useState('');
  const [shared, setShared] = useState(carShared);
  const [uploading, setUploading] = useState(false);
  const carUrl = typeof window === 'undefined' ? '' : `${window.location.origin}/car/${shareId}`;

  async function save(next: Car | null) {
    const { error } = await supabaseBrowser().from('wishlists').update(carToRow(next)).eq('id', listId);
    if (error) return setError('We couldn’t save that. Please try again.');
    onChange(next);
    setEditing(false);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    let next: Car = { year: Number(year) || null, body: body || null, series: car?.series ?? null, engine: car?.engine ?? null, serial: null, nickname: nickname.trim() || null, photo: car?.photo ?? null };
    const sn = serial.toUpperCase().replace(/[\s.\-–]/g, '');
    if (sn) {
      const r = decodeVin(sn);
      if (r.kind === 'error') return setError(r.message);
      if (r.kind === 'serial') next = { ...next, year: r.year, series: r.series, engine: r.v8 ? 'V8' : 'six-cylinder', serial: sn, body: next.body || (r.bodies.length === 1 ? r.bodies[0] : null) };
      if (r.kind === 'style') next = { ...next, year: r.year ?? next.year, body: r.body };
    }
    if (!next.year) return setError('Pick the year, or type the serial number.');
    await save(next);
  }

  if (editing) {
    return (
      <form onSubmit={submit} className="space-y-4 rounded-xl border-[3px] border-brand p-5">
        <h2 className="text-xl">Which car is this list for?</h2>
        <div>
          <label htmlFor="car-nick" className="label">Nickname (optional)</label>
          <input id="car-nick" className="field" placeholder="For example: Big Red" maxLength={40} value={nickname} onChange={(e) => setNickname(e.target.value)} />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="car-year" className="label">Year</label>
            <select id="car-year" className="field" value={year} onChange={(e) => setYear(e.target.value)}>
              <option value="">Choose</option>
              {YEARS.map((y) => <option key={y} value={y}>’{String(y).slice(-2)}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="car-body" className="label">Body style</label>
            <select id="car-body" className="field" value={body} onChange={(e) => setBody(e.target.value)}>
              <option value="">Not sure</option>
              {BODIES.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </div>
        </div>
        <div>
          <label htmlFor="car-serial" className="label">Serial number or cowl tag number (optional)</label>
          <input id="car-serial" className="field uppercase" placeholder="VC57B123456" autoComplete="off" spellCheck={false} value={serial} onChange={(e) => setSerial(e.target.value)} />
        </div>
        {error && <p role="alert" className="text-lg text-matador">{error}</p>}
        <div className="flex flex-col sm:flex-row gap-3">
          <button type="submit" className="btn-main">Save car</button>
          <button type="button" className="btn-plain" onClick={() => setEditing(false)}>Cancel</button>
        </div>
      </form>
    );
  }

  if (!car) {
    return (
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-ivory p-4">
        <p className="text-lg">Is this list for one car? Add it, and we’ll flag parts that might not fit.</p>
        <button type="button" className="btn-plain !w-auto" onClick={() => setEditing(true)}>Add a car</button>
      </section>
    );
  }

  // Cover photo: shrunk in the browser (long side 1600px, JPEG), then saved to
  // car-photos/<user id>/<list id>-<time>.jpg. The old photo is deleted.
  async function uploadPhoto(file: File) {
    if (!car) return;
    setError('');
    setUploading(true);
    try {
      const sb = supabaseBrowser();
      const { data: s } = await sb.auth.getSession();
      if (!s.session) throw new Error('signed out');
      const jpeg = await shrink(file);
      const path = `${s.session.user.id}/${listId}-${Date.now()}.jpg`;
      const { error: upErr } = await sb.storage.from('car-photos').upload(path, jpeg, { contentType: 'image/jpeg' });
      if (upErr) throw upErr;
      const url = sb.storage.from('car-photos').getPublicUrl(path).data.publicUrl;
      const old = car.photo;
      await save({ ...car, photo: url });
      removeStored(old);
    } catch {
      setError('We couldn’t add that photo. Try a JPEG or PNG under 20 MB.');
    }
    setUploading(false);
  }

  async function removePhoto() {
    if (!car?.photo) return;
    const old = car.photo;
    await save({ ...car, photo: null });
    removeStored(old);
  }

  async function setSharing(on: boolean) {
    const { error } = await supabaseBrowser().from('wishlists').update({ car_shared: on }).eq('id', listId);
    if (error) return setError('We couldn’t change sharing. Please try again.');
    setShared(on);
  }

  return (
    <section className="space-y-5 rounded-xl border-[3px] border-brand p-5" aria-label="Project car">
      <CarProfile car={car} shareUrl={shared ? carUrl : undefined}>
        <div className="flex flex-wrap gap-x-5 gap-y-2 text-base">
          <label className="cursor-pointer font-bold text-brand-dark underline underline-offset-4 decoration-2 focus-within:outline focus-within:outline-4 focus-within:outline-[#E8A317]">
            {uploading ? 'Adding photo…' : car.photo ? 'Change photo' : 'Add a cover photo'}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp,image/heic"
              className="sr-only"
              disabled={uploading}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) uploadPhoto(f);
              }}
            />
          </label>
          {car.photo && <button type="button" className="font-bold text-brand-dark underline underline-offset-4 decoration-2" onClick={removePhoto}>Remove photo</button>}
        </div>
      </CarProfile>

      {!car.body && <p className="text-lg">Add the body style so we can check every part fits.</p>}
      {error && <p role="alert" className="text-lg text-matador">{error}</p>}

      <div className="flex flex-col sm:flex-row gap-3">
        <Link href={carFinderHref(car)} className="btn-main sm:!w-auto">Find parts for this car</Link>
        <button type="button" className="btn-plain sm:!w-auto" onClick={() => setEditing(true)}>Change car</button>
        <button type="button" className="btn-plain sm:!w-auto" onClick={async () => {
          const old = car.photo;
          await save(null);
          removeStored(old);
        }}>Remove car</button>
      </div>

      <div className="space-y-3 border-t-2 border-onyx/10 pt-4">
        {shared ? (
          <>
            <ShareButtons url={carUrl} title={carName(car)} what="car" />
            <p className="text-base text-onyx/75">
              Anyone with the link sees the car, its photo and birthday, not your parts list.{' '}
              <button type="button" className="font-bold text-brand-dark underline underline-offset-4 decoration-2" onClick={() => setSharing(false)}>Stop sharing</button>
            </p>
          </>
        ) : (
          <p className="text-base">
            <button type="button" className="font-bold text-brand-dark underline underline-offset-4 decoration-2" onClick={() => setSharing(true)}>Share this car</button>
            <span className="text-onyx/75"> · a page with its photo and birthday, for friends and family</span>
          </p>
        )}
      </div>
    </section>
  );
}

// Deletes an earlier cover photo from storage (only ones in our own bucket).
function removeStored(url: string | null | undefined) {
  const m = url?.match(/\/storage\/v1\/object\/public\/car-photos\/(.+)$/);
  if (m) supabaseBrowser().storage.from('car-photos').remove([decodeURIComponent(m[1])]).catch(() => {});
}

// Phone photos are often 4–10 MB; a 1600px JPEG is plenty for a cover.
async function shrink(file: File): Promise<Blob> {
  if (file.size > 20 * 1024 * 1024) throw new Error('too big');
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions);
  const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * scale);
  c.height = Math.round(bmp.height * scale);
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  return new Promise((ok, fail) => c.toBlob((b) => (b ? ok(b) : fail(new Error('encode'))), 'image/jpeg', 0.85));
}
