export function trackerPhase(alert, now = Date.now()) {
  if (alert.status === 'triggered' || alert.telegram_delivery === 'sent' ||
      alert.email_delivery === 'accepted' || alert.last_notified_at) return 'triggered';
  if (alert.status === 'expired' || Date.parse(alert.tracking_expires_at) <= now ||
      (/^\d{4}-\d{2}-\d{2}$/.test(alert.target_date ?? '') &&
        Date.parse(alert.target_date + 'T23:59:59.999+05:30') < now)) return 'expired';
  if (alert.is_active && alert.last_check_note === 'Booking open. Telegram delivery queued.') return 'queued';
  return alert.is_active ? 'watching' : 'paused';
}

const istDate = (value) => new Date(value).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) + ' IST';

export function trackerDeliveryDetails(alert) {
  const details = [];
  if (alert.triggered_platform) details.push(`Bookings opened on ${alert.triggered_platform}`);
  if (alert.last_notified_at) {
    const label = alert.telegram_delivery === 'sent' ? 'Telegram sent' : 'Notification recorded';
    details.push(`${label} ${istDate(alert.last_notified_at)}`);
  }
  if (alert.delivery_acknowledged_at) details.push(`Receipt confirmed ${istDate(alert.delivery_acknowledged_at)}`);
  if (alert.email_delivery === 'accepted') {
    details.push(alert.email_accepted_at ? `Email accepted ${istDate(alert.email_accepted_at)}` : 'Email accepted');
  }
  if (alert.telegram_delivery === 'failed') details.push('Telegram delivery failed');
  else if (alert.telegram_delivery === 'not_linked') details.push('Telegram was disconnected');
  else if (alert.telegram_delivery === 'not_configured') details.push('Telegram was unavailable');
  else if (!alert.last_notified_at && !alert.delivery_acknowledged_at && alert.email_delivery !== 'accepted') {
    details.push('Delivery unverified');
  }
  return details;
}
