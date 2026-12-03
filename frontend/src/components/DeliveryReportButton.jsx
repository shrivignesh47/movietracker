import { useState } from 'react';
import { Download } from 'lucide-react';
import { toast } from 'react-hot-toast';
import { admin } from '../api';
import { adminDate } from './AdminHealth';

const outcomes = {
  sent: 'Accepted by Telegram',
  failed: 'Rejected by Telegram',
  pending: 'Attempt reserved; outcome unverified',
  uncertain: 'Attempted; outcome unverified',
  not_linked: 'No Telegram link',
  not_configured: 'Bot not configured',
  unverified: 'No verified delivery record',
};
const time = (value) => value ? adminDate(value) : '';

export default function DeliveryReportButton({ userId, alertId = null }) {
  const [busy, setBusy] = useState(false);

  async function download() {
    setBusy(true);
    try {
      const { data, error } = await admin.deliveryReport(userId, alertId);
      if (error) {
        toast.error(error.code === '42501' ? 'Superadmin access is required for this report.' :
          'Could not load the selected alert records. Try again.');
        return;
      }
      if (!data?.alerts?.length) {
        toast.error('No alerts found for this report.');
        return;
      }

      const { default: writeWorkbook } = await import('write-excel-file/browser');
      await writeWorkbook([
        {
          sheet: 'Delivery records',
          data: [[
            'Alert ID', 'Movie', 'City', 'Theatre', 'Language', 'Show date', 'Platform',
            'Tracker created (IST)', 'Tracker status', 'Scanner recorded notification (IST)',
            'Attempt started (IST)', 'Delivery outcome',
            'Telegram message ID', 'Telegram sent (IST)', 'Telegram sent (UTC)',
            'User confirmed (IST)', 'Telegram error code', 'PayU transaction',
            'Order amount (INR)', 'PayU mode',
          ], ...data.alerts.map((row) => [
            String(row.alert_id), row.movie || '', row.city || '', row.theatre || '', row.language || '',
            row.show_date || '', row.platform || (row.tracking_source ? `Configured: ${row.tracking_source}` : ''),
            time(row.created_at), row.tracker_status || '', time(row.scanner_notified_at), time(row.attempted_at),
            outcomes[row.outcome] || 'Unknown', row.message_id ? String(row.message_id) : '',
            time(row.sent_at), row.sent_at ? new Date(row.sent_at).toISOString() : '',
            time(row.acknowledged_at), row.error_code ?? null, row.transaction_id || '',
            row.amount_paise == null ? null : { value: Number(row.amount_paise) / 100, format: '#,##0.00' },
            row.payment_mode || '',
          ])],
          columns: [13, 25, 18, 28, 16, 19, 25, 25, 16, 36, 25, 37, 22, 25, 31, 25, 21, 28, 21, 15].map((width) => ({ width })),
        },
        {
          sheet: 'Report notes',
          data: [
            ['Customer', data.email || ''],
            ['Scope', alertId ? 'One tracker' : 'One account'],
            ['Generated (IST)', time(new Date())],
            ...(data.legacy ? [['Data source', 'Tracker history only. The Telegram evidence function is not available in this environment.']] : []),
            ['Telegram acceptance', 'The Bot API returned a message ID and timestamp. It does not prove that the user opened or read the alert.'],
            ['Scanner recorded notification', 'Older scanners logged this time when marking the tracker triggered. This timestamp alone does not verify that Telegram accepted the message.'],
            ['User confirmed', 'Time MovieTracker recorded a Confirm received button tap from the matching private Telegram chat.'],
            ['Missing confirmation', 'No confirmation tap was recorded. A missing tap does not mean the alert was not seen.'],
            ['Unverified records', 'Earlier alerts and uncertain outcomes do not have confirmed Telegram send evidence.'],
            ['Order amount', 'If shown, this is the full linked order amount before refunds. A plan may cover multiple alerts.'],
          ],
          columns: [{ width: 27 }, { width: 114 }],
        },
      ]).toFile(alertId ? 'movietracker-alert-' + alertId + '-delivery.xlsx' : 'movietracker-customer-delivery.xlsx');
    } catch {
      toast.error('Could not save the Excel report. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <button type="button" className="btn-outline whitespace-nowrap" disabled={busy || !userId} onClick={download}>
      <Download size={14} aria-hidden="true" /> {busy ? 'Preparing...' : 'Delivery report'}
    </button>
  );
}
