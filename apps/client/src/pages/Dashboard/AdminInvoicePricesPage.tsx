import { useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import toast from '../../lib/toast';
import { apiRequest } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';

type Prices = { monthlyPriceNgn: number | null; annualPriceNgn: number | null };
type PaymentUrls = { callbackUrl: string; webhookUrl: string };
export default function AdminInvoicePricesPage() {
  const { token, user } = useAuth();
  const { theme } = useTheme();
  const light = theme === 'bumblebee';
  const [monthly, setMonthly] = useState('');
  const [annual, setAnnual] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [paymentUrls, setPaymentUrls] = useState<PaymentUrls | null>(null);
  useEffect(() => {
    if (!token) return;
    apiRequest<PaymentUrls>('/admin/invoices/paystack-urls', {}, token).then(setPaymentUrls).catch(() => setPaymentUrls(null));
    if (user?.role === 'superadmin') {
      apiRequest<Prices>('/admin/invoices/membership-prices', {}, token).then((p) => {
        setMonthly(p.monthlyPriceNgn?.toString() ?? ''); setAnnual(p.annualPriceNgn?.toString() ?? '');
      }).catch((e) => toast.error(e instanceof Error ? e.message : 'Could not load membership prices.')).finally(() => setLoading(false));
    } else setLoading(false);
  }, [token, user?.role]);
  async function save() {
    if (!token) return;
    setSaving(true);
    try {
      const p = await apiRequest<Prices>('/admin/invoices/membership-prices', { method: 'PUT', body: JSON.stringify({ monthlyPriceNgn: Number(monthly), annualPriceNgn: Number(annual) }) }, token);
      setMonthly(String(p.monthlyPriceNgn)); setAnnual(String(p.annualPriceNgn)); toast.success('Membership prices saved.');
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not save membership prices.'); }
    finally { setSaving(false); }
  }
  const panel = light ? 'border-base-300 bg-base-100' : 'border-white/10 bg-[#171813]';
  const input = light ? 'border-base-300 bg-base-100 text-base-content' : 'border-white/15 bg-white/[.04] text-white';
  return <div className="w-full space-y-6">
    <header className="rounded-3xl bg-[#090a08] p-6 pt-9 text-white shadow-sm sm:p-8"><p className="font-mono text-[10px] font-bold uppercase tracking-[.2em] text-[#e6c34f]">Admin settings</p><h1 className="mt-2 font-serif text-3xl font-semibold">Paystack setup</h1><p className="mt-2 text-sm text-white/70">Use these URLs in your Paystack dashboard. Callback is sent at checkout; configure the webhook URL under Developers → Webhooks.</p></header>
    {user?.role === 'superadmin' && <><h2 className="font-serif text-2xl">Invoice membership prices</h2><section className={`grid gap-4 rounded-3xl border p-5 sm:grid-cols-2 sm:p-7 ${panel}`}>
      <label className="space-y-2 text-sm">Monthly price (NGN)<input type="number" min="1" step="0.01" value={monthly} onChange={(e) => setMonthly(e.target.value)} className={`input w-full ${input}`} /></label>
      <label className="space-y-2 text-sm">Annual price (NGN)<input type="number" min="1" step="0.01" value={annual} onChange={(e) => setAnnual(e.target.value)} className={`input w-full ${input}`} /></label>
    </section>
    <button disabled={loading || saving} onClick={() => void save()} className="inline-flex items-center gap-2 rounded-full bg-[#e6c34f] px-6 py-3 text-sm font-bold text-[#17170f] disabled:opacity-50"><Save size={16}/>{saving ? 'Saving…' : 'Save prices'}</button></>}
    <section className={`space-y-4 rounded-3xl border p-5 sm:p-7 ${panel}`}><header><h2 className="font-serif text-2xl">Paystack URLs</h2><p className="mt-1 text-sm opacity-65">Copy the webhook URL into Paystack Dashboard → Developers → Webhooks. The callback URL is sent automatically when checkout starts.</p></header><div className="grid gap-4 lg:grid-cols-2">{([['Webhook URL', paymentUrls?.webhookUrl], ['Callback URL', paymentUrls?.callbackUrl]] as const).map(([label, url]) => <label key={label} className="min-w-0 space-y-2 text-sm"><span>{label}</span><span className="flex gap-2"><input readOnly value={url ?? 'Loading…'} aria-label={label} className={`input min-w-0 flex-1 font-mono text-xs ${input}`} /><button type="button" disabled={!url} onClick={() => { if (url) void navigator.clipboard.writeText(url).then(() => toast.success(`${label} copied.`)).catch(() => toast.error('Could not copy URL.')); }} className="btn btn-outline btn-sm">Copy</button></span></label>)}</div></section>
  </div>;
}
