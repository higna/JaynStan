import { useCallback, useEffect, useState } from 'react';
import { Loader2, Mail, MoreHorizontal, Search, Shield, Trash2, UserRound, UsersRound, X } from 'lucide-react';
import toast from '../../lib/toast';
import { Link } from 'react-router';
import { useAuth } from '../../context/AuthContext';
import { apiRequest } from '../../lib/api';

type ManagedUser = {
  id: string; full_name: string; email: string; phone: string | null;
  role: 'user' | 'staff' | 'admin' | 'superadmin'; email_verified: boolean; created_at: string;
  provider_status: 'pending' | 'approved' | 'rejected' | null;
  invoice_access_status: 'admin' | 'paid' | 'admin_grant' | 'trial' | 'expired' | 'not_started';
  invoice_access_until: string | null;
};
type ManageAction = { type: 'grant' | 'require-payment' | 'delete'; target: ManagedUser };

export default function AdminUsersPage() {
  const { token, user } = useAuth();
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [manageAction, setManageAction] = useState<ManageAction | null>(null);
  const [grantDays, setGrantDays] = useState('365');
  const [actionError, setActionError] = useState('');
  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try { setUsers(await apiRequest<ManagedUser[]>(`/admin/users?search=${encodeURIComponent(search)}`, {}, token)); }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Could not load users.'); }
    finally { setLoading(false); }
  }, [token, search]);
  useEffect(() => { const timer = window.setTimeout(() => void load(), 250); return () => window.clearTimeout(timer); }, [load]);

  async function setRole(target: ManagedUser, role: ManagedUser['role']) {
    if (!token) return;
    setBusy(target.id);
    try {
      await apiRequest(`/admin/users/${target.id}/role`, { method: 'PATCH', body: JSON.stringify({ role }) }, token);
      toast.success(role === 'user' ? 'Account is now invoice-only access.' : `Role updated to ${role}.`);
      await load();
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Could not update account role.'); }
    finally { setBusy(''); }
  }

  async function grantInvoiceAccess(target: ManagedUser) {
    if (!token) return;
    const days = Number(grantDays);
    if (!Number.isInteger(days) || days < 1 || days > 3650) { setActionError('Enter a whole number from 1 to 3650 days.'); return; }
    setBusy(target.id);
    try {
      await apiRequest(`/admin/users/${target.id}/invoice-access`, { method: 'POST', body: JSON.stringify({ days }) }, token);
      const currentAccessEnd = target.invoice_access_status === 'admin_grant' && target.invoice_access_until
        ? new Date(target.invoice_access_until).getTime()
        : Date.now();
      setUsers((items) => items.map((item) => item.id === target.id
        ? { ...item, invoice_access_status: 'admin_grant', invoice_access_until: new Date(Math.max(currentAccessEnd, Date.now()) + days * 86400000).toISOString() }
        : item));
      toast.success(`Invoice access granted to ${target.full_name} for ${days} days.`);
      setManageAction(null);
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Could not grant invoice access.'); }
    finally { setBusy(''); }
  }

  async function requireInvoicePayment(target: ManagedUser) {
    if (!token || target.invoice_access_status === 'paid') return;
    setBusy(target.id);
    try {
      await apiRequest(`/admin/users/${target.id}/require-invoice-payment`, { method: 'POST' }, token);
      setUsers((items) => items.map((item) => item.id === target.id
        ? { ...item, invoice_access_status: 'expired', invoice_access_until: new Date().toISOString() }
        : item));
      toast.success(`${target.full_name} now needs an invoice membership.`);
      setManageAction(null);
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Could not require membership payment.'); }
    finally { setBusy(''); }
  }

  async function deleteAccount(target: ManagedUser) {
    if (!token) return;
    setBusy(target.id);
    try {
      await apiRequest(`/admin/users/${target.id}`, { method: 'DELETE' }, token);
      setUsers((items) => items.filter((item) => item.id !== target.id));
      toast.success('Account deleted.');
      setManageAction(null);
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Could not delete account.'); }
    finally { setBusy(''); }
  }

  function openManageAction(action: ManageAction) {
    setActionError('');
    if (action.type === 'grant') setGrantDays('365');
    setManageAction(action);
  }

  function confirmManageAction() {
    if (!manageAction) return;
    setActionError('');
    if (manageAction.type === 'grant') void grantInvoiceAccess(manageAction.target);
    else if (manageAction.type === 'require-payment') void requireInvoicePayment(manageAction.target);
    else void deleteAccount(manageAction.target);
  }

  async function resendLink(target: ManagedUser) {
    if (!token) return;
    setBusy(target.id);
    try {
      const result = await apiRequest<{ message: string }>(`/admin/users/${target.id}/resend-verification`, { method: 'POST' }, token);
      toast.success(result.message);
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Could not resend the account link.'); }
    finally { setBusy(''); }
  }

  const isSuperadmin = user?.role === 'superadmin';
  return <div className="w-full space-y-6">
    <header className="relative overflow-hidden rounded-3xl bg-[#090a08] p-6 pt-9 text-white shadow-sm sm:p-8 sm:pt-10"><span aria-hidden className="absolute inset-x-0 top-0 h-1 bg-white"/><span aria-hidden className="absolute inset-x-0 top-1 h-[5px] bg-[#e6c34f]"/><p className="font-mono text-[10px] font-bold uppercase tracking-[.2em] text-[#e6c34f]">Platform access</p><div className="mt-2 flex flex-wrap items-end justify-between gap-4"><div><h1 className="font-serif text-3xl font-semibold sm:text-4xl">User management</h1><p className="mt-2 text-sm text-white">Manage roles, provider access, and invoice membership.</p></div><Link to="/dashboard/admin/accounts" className="rounded-full bg-[#e6c34f] px-4 py-2.5 text-xs font-bold text-[#17170f]">Create account</Link></div></header>
    <div className="grid gap-3 sm:grid-cols-3"><Metric title="Listed accounts" value={users.length} icon={UsersRound}/><Metric title="Administrators" value={users.filter((item) => item.role === 'admin' || item.role === 'superadmin').length} icon={Shield}/><Metric title="Staff publishers" value={users.filter((item) => item.role === 'staff').length} icon={UserRound}/></div>
    <section className="relative min-h-[520px] overflow-visible rounded-2xl border border-base-300 bg-base-100"><div className="flex flex-col gap-3 rounded-t-2xl border-b border-base-300 p-4 sm:flex-row sm:items-center sm:justify-between"><div><h2 className="font-semibold">Platform accounts</h2><p className="mt-1 text-xs opacity-60">Admins can grant or extend user invoice and rate card access.</p></div><label className="relative block w-full sm:max-w-xs"><Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 opacity-45"/><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name or email" className="input input-sm w-full pl-9"/></label></div>
      {loading ? <p className="p-8 text-center text-sm opacity-60">Loading accounts…</p> : users.length === 0 ? <p className="p-8 text-center text-sm opacity-60">No matching accounts.</p> : <div className="overflow-visible"><table className="table w-full"><thead><tr><th>Account</th><th>Role</th><th>Provider</th><th>Invoice access</th><th>Joined</th><th>Manage</th></tr></thead><tbody>{users.map((item) => <tr key={item.id}>
        <td><div className="font-semibold">{item.full_name}</div><div className="text-xs opacity-60">{item.email}</div></td>
        <td><span className="badge badge-ghost uppercase">{item.role}</span></td>
        <td className="capitalize">{item.role === 'staff' ? 'Staff' : item.role === 'admin' || item.role === 'superadmin' ? 'Automatic' : item.provider_status ?? 'None'}</td>
        <td><span className="block text-xs capitalize">{item.invoice_access_status.replace('_', ' ')}</span>{item.invoice_access_until && <span className="text-[10px] opacity-55">through {new Date(item.invoice_access_until).toLocaleDateString()}</span>}</td>
        <td className="whitespace-nowrap text-xs">{new Date(item.created_at).toLocaleDateString()}</td>
        <td>{item.id === user?.id || item.role === 'superadmin' && !isSuperadmin ? <span className="text-xs opacity-45">Protected</span> : <details className="dropdown dropdown-end">
          <summary className="btn btn-sm btn-outline list-none gap-2"><MoreHorizontal size={15}/>Manage</summary>
          <ul className="menu dropdown-content z-[100] mt-2 w-56 rounded-box border border-base-300 bg-base-100 p-2 shadow-xl">
            {!item.email_verified && <li><button disabled={busy === item.id} onClick={(event) => { event.currentTarget.closest('details')?.removeAttribute('open'); void resendLink(item); }}><Mail size={14}/>Resend setup link</button></li>}
            {(item.role === 'user' || item.role === 'staff') && <>
              <li><button disabled={busy === item.id} onClick={(event) => { event.currentTarget.closest('details')?.removeAttribute('open'); openManageAction({ type: 'grant', target: item }); }}>{item.invoice_access_status === 'admin_grant' ? 'Extend invoice access' : 'Grant invoice access'}</button></li>
              {item.invoice_access_status !== 'paid' && <li><button disabled={busy === item.id} title="End unpaid trial or admin-granted access" onClick={(event) => { event.currentTarget.closest('details')?.removeAttribute('open'); openManageAction({ type: 'require-payment', target: item }); }}>Require payment</button></li>}
              <li><button disabled={busy === item.id} onClick={(event) => { event.currentTarget.closest('details')?.removeAttribute('open'); void setRole(item, item.role === 'user' ? 'staff' : 'user'); }}>{item.role === 'user' ? 'Make staff' : 'Revoke staff'}</button></li>
            </>}
            {(item.role === 'admin' || item.role === 'superadmin') && <li><button disabled={busy === item.id} onClick={(event) => { event.currentTarget.closest('details')?.removeAttribute('open'); void setRole(item, 'user'); }}>Revoke admin role</button></li>}
            {isSuperadmin && item.role === 'user' && <li><button disabled={busy === item.id} onClick={(event) => { event.currentTarget.closest('details')?.removeAttribute('open'); void setRole(item, 'admin'); }}>Make administrator</button></li>}
            {isSuperadmin && <li><button disabled={busy === item.id} className="text-error" onClick={(event) => { event.currentTarget.closest('details')?.removeAttribute('open'); openManageAction({ type: 'delete', target: item }); }}><Trash2 size={14}/>Delete account</button></li>}
          </ul>
        </details>}</td>
      </tr>)}</tbody></table></div>}
    </section>
    {manageAction && <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) setManageAction(null); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="manage-dialog-title" className="w-full max-w-md rounded-3xl border border-base-300 bg-base-100 p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4"><div><p className="font-mono text-[10px] font-bold uppercase tracking-[.18em] text-[#a88417]">Account action</p><h2 id="manage-dialog-title" className="mt-2 text-xl font-semibold">{manageAction.type === 'grant' ? 'Grant invoice access' : manageAction.type === 'require-payment' ? 'Require membership payment' : 'Delete account'}</h2></div><button type="button" disabled={Boolean(busy)} aria-label="Close popup" onClick={() => setManageAction(null)} className="rounded-full p-2 opacity-60 transition hover:bg-base-200 hover:opacity-100"><X size={18}/></button></div>
        <p className="mt-3 text-sm opacity-65">{manageAction.type === 'grant' ? <>Give <strong className="opacity-100">{manageAction.target.full_name}</strong> access to invoices and rate cards for the selected number of days.</> : manageAction.type === 'require-payment' ? <>End the trial or admin-granted access for <strong className="opacity-100">{manageAction.target.full_name}</strong>. They will need an active membership to create invoices or rate cards.</> : <>Permanently delete <strong className="opacity-100">{manageAction.target.full_name}</strong> ({manageAction.target.email})? This action cannot be undone.</>}</p>
        {manageAction.type === 'grant' && <label className="mt-5 block text-sm font-medium">Access duration in days<input autoFocus type="number" min="1" max="3650" step="1" value={grantDays} onChange={(event) => { setGrantDays(event.target.value); setActionError(''); }} className="input input-bordered mt-2 w-full"/></label>}
        {actionError && <p role="alert" className="mt-3 text-sm text-error">{actionError}</p>}
        <div className="mt-6 flex justify-end gap-2"><button type="button" disabled={Boolean(busy)} onClick={() => setManageAction(null)} className="btn btn-ghost">Cancel</button><button type="button" disabled={Boolean(busy)} onClick={confirmManageAction} className={`btn ${manageAction.type === 'delete' ? 'btn-error' : 'bg-[#e6c34f] text-[#17170f] hover:bg-[#f0d56f]'}`}>{busy ? <Loader2 size={16} className="animate-spin"/> : manageAction.type === 'grant' ? 'Grant access' : manageAction.type === 'require-payment' ? 'Require payment' : 'Delete account'}</button></div>
      </section>
    </div>}
  </div>;
}

function Metric({ title, value, icon: Icon }: { title: string; value: number; icon: typeof UsersRound }) {
  return <article className="flex min-h-28 items-center justify-between rounded-2xl border border-base-300 bg-base-100 p-4"><div><p className="text-xs opacity-60">{title}</p><p className="mt-2 font-serif text-3xl font-semibold">{value.toLocaleString()}</p></div><span className="rounded-xl bg-[#e6c34f]/15 p-3 text-[#a88417]"><Icon size={19}/></span></article>;
}
