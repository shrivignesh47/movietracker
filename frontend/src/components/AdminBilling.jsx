import { useEffect, useState } from 'react';
import { supabase } from '../api';

const views = {
  plans: {
    fields: 'id,user_id,payment_id,trackers_total,trackers_used,expires_at,profiles(email)',
    sort: 'expires_at',
    headings: ['Customer', 'Trackers used', 'Expiry', 'Status'],
    cells: (row) => [
      row.profiles?.email, row.trackers_used + ' / ' + row.trackers_total,
      formatDate(row.expires_at), Date.parse(row.expires_at) > Date.now() ? 'Active' : 'Expired',
    ],
  },
  payments: {
    fields: 'id,user_id,txnid,amount_paise,product_type,status,payu_mode,updated_at,profiles(email)',
    sort: 'updated_at',
    headings: ['Customer', 'Transaction', 'Purchase', 'Amount', 'Status', 'Updated'],
    cells: (row) => [
      row.profiles?.email, row.txnid, row.product_type === 'plan' ? '30-day plan' : 'Movie alert',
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

  useEffect(() => {
    let current = true;
    setResult(null);
    supabase.from(kind).select(view.fields, { count: 'exact' })
      .order(view.sort, { ascending: false }).order('id', { ascending: false })
      .range(page * pageSize, (page + 1) * pageSize - 1)
      .then((response) => { if (current) setResult(response); });
    return () => { current = false; };
  }, [kind, view, page]);

  if (!result) return <p role="status">Loading {kind}…</p>;
  if (result.error) return <p role="alert">Could not load {kind}. Check the database migration and your admin access.</p>;
  if (!result.data.length) return <p>No {kind} found.</p>;

  return (
    <div className="space-y-3">
      <div className="glass-panel rounded-3xl overflow-x-auto">
        <table className="w-full text-left text-sm whitespace-nowrap">
          <thead className="bg-white/5"><tr>{view.headings.map((heading) =>
            <th key={heading} scope="col" className="p-4">{heading}</th>
          )}</tr></thead>
          <tbody className="divide-y divide-white/10">{result.data.map((row) => (
            <tr key={row.id}>{view.cells(row).map((cell, index) =>
              <td key={index} className="p-4 text-white/70">{cell ?? '-'}</td>
            )}</tr>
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
