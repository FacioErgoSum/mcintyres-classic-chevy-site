'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';

// The parts of an order an admin changes by hand: where it's at, and what
// Golden Star's invoice actually came to.

const STATUSES = ['paid', 'ordered', 'shipped', 'delivered', 'cancelled'];

export default function OrderEditor(props: { id: string; status: string; supplierBilled: number | null; note: string | null; estimate: number | null }) {
  const router = useRouter();
  const [status, setStatus] = useState(props.status);
  const [billed, setBilled] = useState(props.supplierBilled == null ? '' : props.supplierBilled.toFixed(2));
  const [note, setNote] = useState(props.note || '');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(change: Record<string, unknown>) {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch('/api/admin/order', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: props.id, ...change }) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
      setMsg({ ok: true, text: 'Saved.' });
      router.refresh();
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : 'Saving failed.' });
    } finally {
      setBusy(false);
    }
  }

  const id = (s: string) => `${s}-${props.id.slice(-8)}`;
  return (
    <form
      className="flex flex-wrap items-end gap-3 rounded-xl bg-brand-light/60 p-3 text-base"
      onSubmit={(e) => {
        e.preventDefault();
        save({ supplierBilled: billed.trim() === '' ? null : billed, note });
      }}
    >
      <label className="flex flex-col" htmlFor={id('status')}>
        <span className="font-bold">Status</span>
        <select
          id={id('status')}
          value={status}
          disabled={busy}
          onChange={(e) => {
            setStatus(e.target.value);
            save({ status: e.target.value });
          }}
          className="rounded-lg border-2 border-onyx bg-white px-2 py-2"
        >
          {STATUSES.map((s) => (
            <option key={s} value={s}>{s[0].toUpperCase() + s.slice(1)}</option>
          ))}
        </select>
      </label>
      <label className="flex flex-col" htmlFor={id('billed')}>
        <span className="font-bold">Golden Star billed us</span>
        <input
          id={id('billed')}
          inputMode="decimal"
          value={billed}
          onChange={(e) => setBilled(e.target.value.replace(/[^0-9.]/g, ''))}
          placeholder={props.estimate == null ? '' : `about ${props.estimate.toFixed(2)}`}
          className="w-40 rounded-lg border-2 border-onyx bg-white px-2 py-2"
        />
      </label>
      <label className="flex min-w-[12rem] flex-1 flex-col" htmlFor={id('note')}>
        <span className="font-bold">Note</span>
        <input id={id('note')} value={note} onChange={(e) => setNote(e.target.value)} className="rounded-lg border-2 border-onyx bg-white px-2 py-2" />
      </label>
      <button className="btn-main !w-auto" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
      {msg && <p className={`w-full font-bold ${msg.ok ? 'text-brand' : 'text-matador'}`} role="status">{msg.text}</p>}
    </form>
  );
}
