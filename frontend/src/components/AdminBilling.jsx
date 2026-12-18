import { useEffect, useState } from 'react';
import { toast } from 'react-hot-toast';
import { plans, supabase } from '../api';

const views = {
  plans: {
    fields: 'id,user_id,payment_id,trackers_total,trackers_used,expires_at,cancelled_at,profiles(email)',
    sort: 'expires_at',
    headings: ['Customer', 'Trackers used', 'Expiry', 'Status'],
    cells: (row) => [
      row.profiles?.email, row.trackers_used + ' / ' + row.trackers_total,
      formatDate(row.expires_at), row.cancelled_at ? 'Cancelled' : Date.parse(row.expires_at) > Date.now() ? 'Active' : 'Expired',
    ],
  },
  payments: {
    fields: 'id,user_id,txnid,amount_paise,product_type,status,payu_mode,updated_at,profiles(email)',
    sort: 'updated_at',
    headings: ['Customer', 'Transaction', 'Purchase', 'Amount', 'Status', 'Updated'],
    cells: (row) => [
      row.profiles?.email, row.txnid, row.amount_paise === 0 ? 'Coupon redemption' : row.product_type === 'plan' ? 'Subscription' : 'Movie alert',
      (row.amount_paise / 100).toLocaleString('en-IN', { style: 'currency', currency: 'INR' }),
      row.status + (row.payu_mode === 'test' ? ' (test)' : ''), formatDate(row.updated_at),
    ],
  },
};
const pageSize = 50;
const formatDate = (value) => new Date(value).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });

export default function AdminBilling({ kind }) {
  const view = views[kind];
  const [page, setPage] = useState(0);
  const [result, setResult] = useState(null);
  const [cancelling, setCancelling] = useState(null);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let current = true;
    setResult(null);
    supabase.from(kind).select(view.fields, { count: 'exact' })
      .order(view.sort, { ascending: false }).order('id', { ascending: false })
      .range(page * pageSize, (page + 1) * pageSize - 1)
      .then((response) => { if (current) setResult(response); });
    return () => { current = false; };
  }, [kind, view, page, revision]);

  async function cancelPlan(row) {
    if (!window.confirm(`End the plan for ${row.profiles?.email || 'this customer'} now? Its trackers will stop. This does not issue a refund.`)) return;
    setCancelling(row.id);
    try {
      const { data, error } = await plans.cancel(row.id);
      if (error || !data) throw error || new Error('Plan already ended');
      toast.success('Subscription cancelled');
      setRevision((previous) => previous + 1);
    } catch {
      toast.error('Could not cancel this subscription.');
    } finally {
      setCancelling(null);
    }
  }

  if (!result) return <p role="status">Loading {kind}…</p>;
  if (result.error) return <p role="alert">Could not load {kind}. Check the database migration and your admin access.</p>;
  if (!result.data.length) return <p>No {kind} found.</p>;

  return (
    <div className="space-y-3">
      <div className="glass-panel rounded-3xl overflow-x-auto">
        <table className="w-full text-left text-sm whitespace-nowrap">
          <thead className="bg-white/5"><tr>{view.headings.map((heading) =>
            <th key={heading} scope="col" className="p-4">{heading}</th>
          )}{kind === 'plans' && <th scope="col" className="p-4">Actions</th>}</tr></thead>
          <tbody className="divide-y divide-white/10">{result.data.map((row) => (
            <tr key={row.id}>{view.cells(row).map((cell, index) =>
              <td key={index} className="p-4 text-white/70">{cell ?? '-'}</td>
            )}{kind === 'plans' && <td className="p-4">
              {!row.cancelled_at && Date.parse(row.expires_at) > Date.now() && (
                <button type="button" className="btn-outline text-red-300" disabled={cancelling !== null} onClick={() => cancelPlan(row)}>
                  {cancelling === row.id ? 'Cancelling...' : 'Cancel plan'}
                </button>
              )}
            </td>}</tr>
          ))}</tbody>
        </table>
      </div>
      <div className="flex items-center gap-3 text-sm">
        <button className="btn-outline" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button>
        <span>Page {page + 1} of {Math.ceil(result.count / pageSize)}</span>
        <button className="btn-outline" disabled={(page + 1) * pageSize >= result.count} onClick={() => setPage(page + 1)}>Next</button>
      </div>
    </div>
  );
}
