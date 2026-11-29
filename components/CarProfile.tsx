'use client';
import { useEffect, useState } from 'react';
import { carCover, carLabel, carName, type Car } from '@/lib/cars';
import { decodeVin } from '@/lib/vin';
import { BIRTHDAY_SOURCE, ageOn, birthdayGoogleUrl, birthdayIcs, birthdayLong, carBirthday, isBirthday, ordinal } from '@/lib/birthday';

// A project car at a glance: cover picture, name, birthday and the main facts.
// Used on the owner's list page and on the car's public share page (/car/…).
// children: the owner's buttons, shown under the facts.
export default function CarProfile({ car, shareUrl, children }: { car: Car; shareUrl?: string; children?: React.ReactNode }) {
  const birthday = carBirthday(car.serial);
  const decoded = car.serial ? decodeVin(car.serial) : null;
  const plant = decoded?.kind === 'serial' ? decoded.plant : null;
  const name = carName(car);

  // Age and the birthday wish go by the viewer's own date, so they're worked out in the browser.
  const [today, setToday] = useState<Date | null>(null);
  useEffect(() => setToday(new Date()), []);
  const age = birthday && today ? ageOn(birthday.date, today) : null;
  const party = birthday && today ? isBirthday(birthday.date, today) : false;

  // "Big Red’s birthday"; names that already end in ’s ("Dad’s ’57’s") read better as "Birthday: Dad’s ’57".
  const title = /[’']s\b/i.test(name) ? `Birthday: ${name}` : `${name}’s birthday`;
  const note = birthday
    ? `${carLabel(car)}${plant ? `, No. ${birthday.number.toLocaleString('en-US')} built in ${plant}` : ''}. Born ${birthdayLong(birthday.date)}.`
    : '';

  function downloadIcs() {
    if (!birthday) return;
    const blob = new Blob([birthdayIcs(birthday.date, title, note, shareUrl)], { type: 'text/calendar;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${name.replace(/[^\w’' -]+/g, '').trim() || 'car'} birthday.ics`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }

  return (
    <div className="space-y-4">
      <div className={`overflow-hidden rounded-xl ${car.photo ? 'bg-onyx/5' : 'bg-[#ECEDEE] px-6 py-8 sm:px-10'}`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={carCover(car)}
          alt={car.photo ? `Photo of ${name}` : `Silhouette of a ’${String(car.year).slice(-2)} Chevrolet`}
          className={car.photo ? 'aspect-[16/9] w-full object-cover' : 'mx-auto w-full max-w-md opacity-90'}
          loading="lazy"
          decoding="async"
        />
      </div>

      {party && age !== null && age > 0 && (
        <p className="font-script text-3xl text-brand leading-tight" role="status">Happy {ordinal(age)} birthday, {name}!</p>
      )}

      <div className="space-y-1">
        <p className="text-base font-bold uppercase tracking-wide text-brand-dark">Project car</p>
        <p className="text-2xl font-bold">{name}</p>
        {car.nickname && <p className="text-xl">{carLabel(car)}</p>}
      </div>

      <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
        {birthday && (
          <Fact label="Birthday">
            {birthdayLong(birthday.date)}
            {age !== null && age > 0 && <span className="text-onyx/70"> · {age} years old</span>}
          </Fact>
        )}
        {birthday && plant && <Fact label="Built">No. {birthday.number.toLocaleString('en-US')} in {plant}</Fact>}
        {!birthday && plant && <Fact label="Built">{plant}</Fact>}
        {car.engine && <Fact label="Engine">{car.engine}</Fact>}
        {car.serial && <Fact label="Serial number"><span className="font-mono tracking-wider">{car.serial}</span></Fact>}
      </dl>

      {birthday && (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
          <button type="button" className="btn-plain !w-auto !min-h-[48px] !px-4 !text-base gap-2" onClick={downloadIcs}>
            <svg aria-hidden width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4M12 13v5M9.5 15.5h5" /></svg>
            Add birthday to calendar
          </button>
          <a className="text-base" href={birthdayGoogleUrl(birthday.date, title, note)} target="_blank" rel="noopener noreferrer">Google Calendar</a>
        </div>
      )}

      {children}

      {birthday && (
        <p className="border-t-2 border-onyx/10 pt-3 text-sm text-onyx/65 max-w-[60ch]">
          Birthday estimated from the plant’s month-end serial numbers and working days (good to about three days). Source:{' '}
          <a href={BIRTHDAY_SOURCE.url} target="_blank" rel="noopener noreferrer" className="text-onyx/75">{BIRTHDAY_SOURCE.publisher}, “{BIRTHDAY_SOURCE.title}”</a>.
        </p>
      )}
    </div>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-sm font-bold uppercase tracking-wide text-onyx/60">{label}</dt>
      <dd className="text-lg">{children}</dd>
    </div>
  );
}
