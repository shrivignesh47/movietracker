import { timingSafeEqual } from 'node:crypto';
import { Buffer } from 'node:buffer';

const emailPattern = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i;
const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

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
  const { id, recipient, message, subject } = request.method === 'POST'
    ? (await request.json().catch(() => null) ?? {}) : {};
  if (request.method === 'POST' &&
      (typeof id !== 'string' || !uuidPattern.test(id) ||
      typeof recipient !== 'string' || recipient.length > 254 || !emailPattern.test(recipient) ||
      typeof message !== 'string' || !message.trim() || message.length > 4000 ||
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
    const result = await transport.sendMail({
      from: { name: 'MovieTracker', address: user }, to: { address: recipient, name: '' },
      messageId: `<${id}@movietracker.webuildin.tech>`,
      subject: subject ?? 'MovieTracker booking alert', text: message,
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
