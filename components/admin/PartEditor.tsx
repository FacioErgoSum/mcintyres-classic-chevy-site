'use client';
import { useState } from 'react';
import type { AdminPart } from '@/lib/admin-catalog';
import { CARD_FEE, MARKUP, MIN_MARGIN, SHELL_OFF_RETAIL, marginOf, offRetail, pct, rulePrice, usd } from '@/lib/margins';
import Fresh from './Fresh';

async function send(body: Record<string, unknown>): Promise<AdminPart> {
  const res = await fetch('/api/admin/price', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || `Saving failed (${res.status})`);
  return json.part as AdminPart;
}

function Stat({ label, value, note, tone }: { label: string; value: string; note?: string; tone?: 'bad' | 'good' }) {
  return (
    <div className="rounded-lg bg-white p-3">
      <dt className="text-sm font-bold uppercase tracking-wide text-onyx/65">{label}</dt>
      <dd className={`text-xl font-bold ${tone === 'bad' ? 'text-matador' : tone === 'good' ? 'text-brand' : ''}`}>{value}</dd>
      {note && <dd className="text-sm text-onyx/70">{note}</dd>}
    </div>
  );
}

/** Cost, margin, freshness and edit controls for one part. Admin only. */
export default function PartEditor({ part, onChange }: { part: AdminPart; onChange?: (p: AdminPart) => void }) {
  const [p, setP] = useState(part);
  const [draft, setDraft] = useState(part.price != null ? part.price.toFixed(2) : '');
  const [qty, setQty] = useState(part.stock.qty != null ? String(part.stock.qty) : '');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const m = marginOf(p.price, p.cost);
  const off = offRetail(p.price, p.gsRetail);
  const rule = rulePrice(p.cost, p.gsRetail, p.shell);
  const draftNum = Number(draft);
  const draftOk = draft !== '' && Number.isFinite(draftNum) && draftNum > 0;
  const preview = draftOk ? marginOf(draftNum, p.cost) : null;
  const changed = draftOk && Math.abs(draftNum - (p.price ?? 0)) >= 0.005;

  async function run(body: Record<string, unknown>, done: string) {
    setBusy(true);
    setMsg(null);
    try {
      const next = await send({ handle: p.handle, ...body });
      setP(next);
      setDraft(next.price != null ? next.price.toFixed(2) : '');
      setQty(next.stock.qty != null ? String(next.stock.qty) : '');
      onChange?.(next);
      setMsg({ ok: true, text: done });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : 'Saving failed' });
    } finally {
      setBusy(false);
    }
  }

  const stockLine =
    p.stock.status == null ? 'Not tracked' : p.stock.status === 'out' ? 'Out of stock' : p.stock.text || `${p.stock.qty} in stock`;

  return (
    <div className="space-y-4">
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <Stat label="Our price" value={usd(p.price)} note={p.locked ? 'Set by hand (locked)' : 'Auto (pricing.js)'} />
        <Stat label="Our cost" value={usd(p.cost)} note={p.supplier === 'mcintyre' ? 'Dad’s cost' : 'Golden Star dealer price'} />
        <Stat label="Golden Star retail" value={usd(p.gsRetail)} note={off == null ? undefined : off > 0.0005 ? `We’re ${pct(off)} under` : off < -0.0005 ? `We’re ${pct(-off)} OVER` : 'Same as Golden Star'} />
        <Stat
          label="Margin"
          value={m ? `${usd(m.dollars)}` : '—'}
          note={m ? `${pct(m.pct)} after ${pct(CARD_FEE, 0)} card fee` : 'No cost on file'}
          tone={m ? (m.pct < MIN_MARGIN - 0.0005 ? 'bad' : 'good') : undefined}
        />
        <Stat label={p.shell ? `${pct(SHELL_OFF_RETAIL, 0)} under Golden Star` : `Cost + ${pct(MARKUP, 0)}`} value={usd(rule)} note={p.shell ? 'Body shell rule' : 'pricing.js rule'} />
        <Stat label="Ships" value={p.freight ? 'Freight' : 'Ground'} note={p.freight ? 'Truck freight, $275 per order' : 'Boxed, ground'} />
      </dl>

      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-base">
        <span>
          GS price checked: <Fresh kind="price" at={p.scrapedAt} />
        </span>
        <span>
          Stock: <strong>{stockLine}</strong> <Fresh kind="stock" at={p.stock.checkedAt} />
        </span>
        {!p.published && <span className="rounded-md bg-onyx px-2 py-0.5 text-sm font-bold text-white">Hidden from the site</span>}
      </div>

      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (changed) run({ price: draftNum }, 'Price saved and locked. It shows on the site now.');
        }}
      >
        <label htmlFor={`price-${p.handle}`} className="block font-bold">
          Change our price
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xl font-bold">$</span>
          <input
            id={`price-${p.handle}`}
            inputMode="decimal"
            value={draft}
            onChange={(e) => setDraft(e.target.value.replace(/[^0-9.]/g, ''))}
            className="w-36 rounded-lg border-[3px] border-onyx px-3 py-2 text-xl"
          />
          <button type="submit" className="btn-main !w-auto" disabled={busy || !changed}>
            Save price
          </button>
          {p.locked && (
            <button type="button" className="btn-plain !w-auto" disabled={busy} onClick={() => run({ unlock: true }, 'Unlocked. The next `npm run upload` sets the price from pricing.js.')}>
              Unlock
            </button>
          )}
        </div>
        {changed && preview && (
          <p className={`text-base ${preview.pct < MIN_MARGIN ? 'text-matador font-bold' : ''}`}>
            At {usd(draftNum)}: margin {usd(preview.dollars)} ({pct(preview.pct)})
            {preview.dollars < 0 ? ' — that’s a loss on every sale.' : preview.pct < MIN_MARGIN ? ` — under ${pct(MIN_MARGIN, 0)}.` : ''}
            {p.gsRetail != null && draftNum > p.gsRetail + 0.005 ? ' Higher than Golden Star’s own price.' : ''}
          </p>
        )}
      </form>

      {p.supplier !== 'mcintyre' && (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (qty !== '') run({ stockQty: Number(qty) }, 'Stock saved. The next stock check replaces it.');
          }}
        >
          <label htmlFor={`qty-${p.handle}`} className="block font-bold">
            Golden Star stock (set by hand)
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <input
              id={`qty-${p.handle}`}
              inputMode="numeric"
              value={qty}
              onChange={(e) => setQty(e.target.value.replace(/\D/g, ''))}
              className="w-24 rounded-lg border-[3px] border-onyx px-3 py-2 text-xl"
            />
            <button type="submit" className="btn-plain !w-auto" disabled={busy || qty === ''}>
              Save stock
            </button>
            <button type="button" className="btn-plain !w-auto" disabled={busy || p.stock.status === 'out'} onClick={() => run({ stockQty: 0 }, 'Marked out of stock.')}>
              Mark out of stock
            </button>
          </div>
        </form>
      )}

      {msg && (
        <p role="status" className={`rounded-lg p-3 text-base ${msg.ok ? 'bg-brand-light' : 'bg-matador/10 text-matador-dark'}`}>
          {msg.text}
        </p>
      )}
    </div>
  );
}
