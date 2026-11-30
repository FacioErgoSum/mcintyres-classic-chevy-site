import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { getPart } from '@/lib/catalog';
import { BODIES } from '@/lib/fitment';
import { PHOTO_LINK_DAYS, sendQuestionEmail } from '@/lib/question-email';

// Saves a customer question and photos to Supabase (table consult_requests,
// private bucket customer-photos), then emails it to you. See supabase/questions.sql.
export async function POST(req: Request) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!url || !secret) return NextResponse.json({ error: 'Questions aren’t set up yet.' }, { status: 503 });

  const form = await req.formData();
  const text = (k: string, max: number) => String(form.get(k) ?? '').trim().slice(0, max);

  // Spam traps. A bot that fills the hidden field, or sends the form within a few
  // seconds of loading it, is told it worked and nothing is saved or emailed.
  const started = Number(text('started', 20));
  if (text('mc_trap_7f', 200) || (started && Date.now() - started < 3000)) {
    console.warn('Ask form: spam trap caught a message; not saved.');
    return NextResponse.json({ ok: true });
  }
  const turnstileSecret = process.env.TURNSTILE_SECRET_KEY;
  if (turnstileSecret) {
    const check = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      body: new URLSearchParams({
        secret: turnstileSecret,
        response: text('cf-turnstile-response', 4096),
        remoteip: req.headers.get('x-nf-client-connection-ip') || req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || '',
      }),
    })
      .then((r) => r.json() as Promise<{ success?: boolean }>)
      .catch(() => ({ success: false }));
    if (!check.success) {
      return NextResponse.json({ error: 'We couldn’t confirm you’re a person. Please wait for the check above the button to finish.' }, { status: 400 });
    }
  }
  const name = text('name', 120);
  const email = text('email', 200);
  const message = text('message', 5000);
  if (!name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !message) {
    return NextResponse.json({ error: 'Please fill in your name, a valid email and your question.' }, { status: 400 });
  }

  const db = createClient(url, secret, { auth: { persistSession: false } });
  const photos = form.getAll('photos').filter((f): f is File => f instanceof File && f.size > 0).slice(0, 6);
  const paths: string[] = [];
  const folder = `${new Date().toISOString().slice(0, 10)}/${crypto.randomUUID()}`;
  for (const [i, f] of photos.entries()) {
    if (f.size > 10 * 1024 * 1024 || !f.type.startsWith('image/')) continue;
    const ext = (f.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
    const path = `${folder}/${i + 1}.${ext}`;
    const { error } = await db.storage.from('customer-photos').upload(path, f, { contentType: f.type });
    if (!error) paths.push(path);
    else console.error(`Ask form: photo upload failed: ${error.message}`);
  }

  const year = Number(text('year', 4)) || null;
  const body = text('body', 40) || null;
  const handle = text('part', 200) || null;
  const { error } = await db.from('consult_requests').insert({
    name,
    email,
    car_year: year,
    body_style: body,
    part_handle: handle,
    message,
    photo_paths: paths,
  });
  if (error) {
    // Shows in the terminal running the site, or Netlify → Logs → Functions.
    const hint = /relation|does not exist|schema cache/i.test(error.message)
      ? ' (the consult_requests table is missing: run supabase/questions.sql in the Supabase SQL editor)'
      : /api key|jwt|apikey|unauthorized|permission|row-level/i.test(error.message)
        ? ' (check SUPABASE_SECRET_KEY: it must be the secret key, not the publishable one)'
        : '';
    console.error(`Ask form: saving the message failed: ${error.message}${hint}`);
    return NextResponse.json({ error: 'Your message didn’t save. Please email us at g3chevyparts@gmail.com instead, and we’ll look into it.' }, { status: 500 });
  }

  // Email it. The message is already saved, so a failed email doesn't fail the form.
  try {
    const signed = paths.length ? (await db.storage.from('customer-photos').createSignedUrls(paths, PHOTO_LINK_DAYS * 86400)).data || [] : [];
    const part = handle ? await getPart(handle).catch(() => null) : null;
    const raw = (process.env.NEXT_PUBLIC_SITE_URL || '').trim().replace(/\/+$/, '');
    const site = raw ? (/^https?:\/\//.test(raw) ? raw : `https://${raw}`) : new URL(req.url).origin;
    await sendQuestionEmail({
      name,
      email,
      year,
      body: BODIES.find((b) => b.id === body)?.name ?? body,
      part: part ? { name: part.name, url: `${site}/parts/${part.handle}` } : null,
      message,
      photos: signed.map((s) => s.signedUrl).filter((u): u is string => !!u),
    });
  } catch (e) {
    console.error(`Ask form: saved, but the email didn’t send: ${e instanceof Error ? e.message : e}`);
  }
  return NextResponse.json({ ok: true });
}
