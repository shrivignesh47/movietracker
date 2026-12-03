import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { toast } from 'react-hot-toast';
import { admin, supabase } from '../api';
import { adminDate } from './AdminHealth';
import { rupees } from './AdminOverview';

const pageSize = 50;
const exportPageSize = 500;
const amount = (paise) => ({ value: Number(paise) / 100, format: '#,##0.00' });

export default function AdminPaidCustomers() {
  const [cursors, setCursors] = useState([null]);
  const [result, setResult] = useState(null);
  const [exporting, setExporting] = useState(false);
  const cursor = cursors.at(-1);

  useEffect(() => {
    let alive = true;
    setResult(null);
    admin.paidCustomers(cursor, pageSize + 1).then((response) => {
      if (alive) setResult(response);
    });
    return () => { alive = false; };
  }, [cursor]);

  async function exportWorkbook() {
    setExporting(true);
    try {
      const [{ default: writeWorkbook }, customers, transactions] = await Promise.all([
        import('write-excel-file/browser'),
        collectRows((after) => admin.paidCustomers(after, exportPageSize), 'user_id'),
        collectRows((after) => supabase.from('payments')
          .select('id,txnid,product_type,amount_paise,updated_at,profiles(email)')
          .eq('status', 'success').eq('payu_mode', 'live')
          .gt('id', after ?? 0).order('id').limit(exportPageSize), 'id'),
      ]);
      await writeWorkbook([
        {
          sheet: 'Paid customers',
          data: [
            ['Name', 'Email', 'Successful payments', 'Gross paid (INR)', 'Latest payment (IST)'],
            ...customers.map((row) => [
              row.name || '', row.email, Number(row.payment_count),
              amount(row.gross_paise), adminDate(row.last_payment_at),
            ]),
          ],
          columns: [{ width: 24 }, { width: 38 }, { width: 22 }, { width: 22 }, { width: 28 }],
        },
        {
          sheet: 'Transactions',
          data: [
            ['Transaction ID', 'Email', 'Purchase', 'Paid (INR)', 'Payment updated (IST)'],
            ...transactions.map((row) => [
              row.txnid, row.profiles?.email ?? '', row.product_type === 'plan' ? 'Plan' : 'Movie alert',
              amount(row.amount_paise), adminDate(row.updated_at),
            ]),
          ],
          columns: [{ width: 27 }, { width: 38 }, { width: 19 }, { width: 19 }, { width: 28 }],
        },
      ]).toFile('movietracker-paid-customers.xlsx');
    } catch {
      toast.error('Could not export paid customers.');
    } finally {
      setExporting(false);
    }
  }

  const rows = (result?.data ?? []).slice(0, pageSize);
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold">Paid customers</h2>
          <p className="mt-1 text-sm text-white/55">Successful live PayU payments in INR before refunds.</p>
        </div>
        <button className="btn-primary" type="button" disabled={exporting || !rows.length} onClick={exportWorkbook}>
          <Download size={16} /> {exporting ? 'Preparing workbook...' : 'Download Excel'}
        </button>
      </div>

      {!result && <p role="status">Loading paid customers...</p>}
      {result?.error && <p role="alert">Could not load paid customers. Check the database migrations.</p>}
      {result && !result.error && !rows.length && <p>No successful live payments found.</p>}

      {rows.length > 0 && <div className="glass-panel overflow-x-auto rounded-2xl">
        <table className="w-full whitespace-nowrap text-left text-sm">
          <thead className="bg-white/5"><tr>
            {['Customer', 'Email', 'Payments', 'Gross paid', 'Latest payment (IST)'].map((label) =>
              <th scope="col" key={label} className="p-4">{label}</th>)}
          </tr></thead>
          <tbody className="divide-y divide-white/10">
            {rows.map((row) => <tr key={row.user_id}>
              <td className="p-4">{row.name || 'Unnamed'}</td>
              <td className="p-4 text-white/65">{row.email}</td>
              <td className="p-4 tabular-nums">{row.payment_count}</td>
              <td className="p-4 font-semibold tabular-nums">{rupees(row.gross_paise)}</td>
              <td className="p-4 text-white/65">{adminDate(row.last_payment_at)}</td>
            </tr>)}
          </tbody>
        </table>
      </div>}
      {(result?.data?.length > pageSize || cursor) && <div className="flex items-center gap-3">
        <button className="btn-outline" disabled={!cursor} onClick={() => setCursors(cursors.slice(0, -1))}>Previous</button>
        <span className="text-sm text-white/60">Page {cursors.length}</span>
        <button className="btn-outline" disabled={!(result?.data?.length > pageSize)}
          onClick={() => setCursors([...cursors, rows.at(-1).user_id])}>Next</button>
      </div>}
    </section>
  );
}

async function collectRows(load, key) {
  const rows = [];
  let after = null;
  while (true) {
    const { data, error } = await load(after);
    if (error) throw error;
    rows.push(...data);
    if (data.length < exportPageSize) return rows;
    after = data.at(-1)[key];
  }
}
