import { timingSafeEqual } from 'node:crypto';
import { Buffer } from 'node:buffer';

const emailPattern = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i;
const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const htmlEscape = (text) => text.replace(/[&<>"']/g, (char) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const tracker = 'https://movietracker.webuildin.tech';
const tagline = 'Book tickets before they sell out';

function safePoster(value) {
  if (typeof value !== 'string' || value.length > 2000) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

function campaignLayout(subject, message, poster) {
  const paragraphs = message.trim().split(/\r?\n\s*\r?\n/);
  const linkIndex = paragraphs.findIndex((paragraph) => /^https:\/\/\S+$/i.test(paragraph.trim()) && safePoster(paragraph.trim()));
  const action = linkIndex >= 0 ? safePoster(paragraphs.splice(linkIndex, 1)[0].trim()) : null;
  const preferenceIndex = paragraphs.findIndex((paragraph) => paragraph ===
    `Manage offer emails: ${tracker}/subscription#email-preferences`);
  if (preferenceIndex >= 0) paragraphs.splice(preferenceIndex, 1);
  const copy = paragraphs.map((paragraph) =>
    `<p style="margin:0 0 16px">${htmlEscape(paragraph).replace(/\r?\n/g, '<br>')}</p>`).join('');
  const path = action ? new URL(action).pathname : '';
  const label = path.startsWith('/movies/') ? 'View showtimes'
    : path === '/alerts' ? 'View my alerts' : path === '/subscription' ? 'Explore plans' : 'Browse movies';

  return `<!doctype html><html lang="en"><body style="margin:0;background:#f2f0f4;color:#201921;font:16px/1.6 Arial,sans-serif">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f2f0f4">
    <tr><td align="center" style="padding:24px 10px">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:580px;background:#fff;border:1px solid #e1dce5;border-radius:12px">
        <tr><td style="padding:22px 26px;background:#15111a;color:#fff;border-radius:12px 12px 0 0">
          <img src="${tracker}/movietracker-logo.png" alt="MovieTracker" width="148" style="display:block;width:148px;max-width:100%;height:auto">
          <p style="margin:8px 0 0;color:#f5c0d6;font-size:14px">${tagline}</p>
        </td></tr>
        <tr><td style="padding:24px 26px">
          <h1 style="margin:0 0 18px;font-size:25px;line-height:1.3">${htmlEscape(subject)}</h1>
          ${poster ? `<img src="${htmlEscape(poster)}" alt="Movie poster" width="220" style="display:block;max-width:100%;height:auto;margin:0 auto 20px;border-radius:8px">` : ''}
          ${copy}
          ${action ? `<a href="${htmlEscape(action)}" style="display:inline-block;background:#a41652;color:#fff;font-weight:bold;text-decoration:none;padding:10px 18px;border-radius:8px">${label}</a>` : ''}
        </td></tr>
        <tr><td style="padding:17px 26px;background:#f8f5f8;border-top:1px solid #e1dce5;color:#4b3f4e;font-size:13px;border-radius:0 0 12px 12px">
          <strong>MovieTracker by Webuildin</strong><br>
          <a href="${tracker}" style="color:#8e1445">Visit MovieTracker</a> &nbsp;·&nbsp;
          <a href="${tracker}/contact" style="color:#8e1445">Contact support</a>
          ${preferenceIndex >= 0 ? ` &nbsp;·&nbsp; <a href="${tracker}/subscription#email-preferences" style="color:#8e1445">Email preferences</a>` : ''}
        </td></tr>
      </table>
    </td></tr>
  </table></body></html>`;
}

export async function bookingEmail(request, env, createTransport) {
  const reply = (status, body) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
  const { BOOKING_SMTP_TOKEN: token, GMAIL_SMTP_USER: user, GMAIL_SMTP_APP_PASSWORD: pass } = env;
  if (!token || !user || !pass) return reply(503, { outcome: 'unavailable' });
  const actual = Buffer.from(request.headers.get('Authorization') || '');
  const expected = Buffer.from('Bearer ' + token);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    return reply(401, { outcome: 'unauthorized' });
  }
  if (request.method !== 'POST' && request.method !== 'GET') return reply(405, { outcome: 'invalid' });
  if (request.method === 'GET' && new URL(request.url).searchParams.get('capabilities') === '1') {
    return reply(200, { campaign_posters: true, branded_campaigns: true });
  }
  const { id, recipient, message, subject, poster_url: posterUrl, campaign } = request.method === 'POST'
    ? (await request.json().catch(() => null) ?? {}) : {};
  const poster = safePoster(posterUrl);
  if (request.method === 'POST' &&
      (typeof id !== 'string' || !uuidPattern.test(id) ||
      typeof recipient !== 'string' || recipient.length > 254 || !emailPattern.test(recipient) ||
      typeof message !== 'string' || !message.trim() || message.length > 4000 || (posterUrl != null && !poster) ||
      (subject != null && (typeof subject !== 'string' || !subject.trim() || subject.length > 120 || /[\r\n]/.test(subject))))) {
    return reply(400, { outcome: 'invalid' });
  }
  const transport = createTransport({
    host: 'smtp.gmail.com', port: 465, secure: true,
    auth: { user, pass: pass.replace(/\s/g, '') },
    connectionTimeout: 4500, greetingTimeout: 4500, socketTimeout: 4500,
  });
  try {
    if (request.method === 'GET') {
      await transport.verify();
      return reply(200, { outcome: 'ready' });
    }
    const mailSubject = subject ?? 'MovieTracker booking alert';
    const plainMessage = poster ? `Movie poster: ${poster}\n\n${message}` : message;
    const result = await transport.sendMail({
      from: { name: 'MovieTracker', address: user }, to: { address: recipient, name: '' },
      messageId: `<${id}@movietracker.webuildin.tech>`,
      subject: mailSubject,
      text: campaign === true ? `MovieTracker · ${tagline}\n\n${plainMessage}\n\nSupport: ${tracker}/contact` : plainMessage,
      ...(campaign === true && { html: campaignLayout(mailSubject, message, poster) }),
    });
    return reply(200, { outcome: 'accepted', message_id: result.messageId });
  } catch (error) {
    const status = Number(error.responseCode);
    if (error.code === 'EAUTH') return reply(503, { outcome: 'unavailable' });
    if (status >= 400 && status < 500) return reply(503, { outcome: 'retry' });
    if (status >= 500) return reply(422, { outcome: 'rejected' });
    return reply(502, { outcome: 'uncertain' });
  } finally {
    transport.close();
  }
}
