import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';

// Run the real Edge Functions with their remote imports and Deno replaced.
const stubs = {
  'https://esm.sh/@supabase/supabase-js@2': 'export const createClient = () => globalThis.fakeDb;',
  'https://deno.land/std@0.168.0/http/server.ts': 'export const serve = (handler) => Deno.serve(handler);',
};
registerHooks({
  resolve: (specifier, context, next) => stubs[specifier]
    ? { url: 'data:text/javascript,' + encodeURIComponent(stubs[specifier]), shortCircuit: true }
    : next(specifier, context),
});
const env = { SUPABASE_URL: 'http://db.test', SUPABASE_SERVICE_ROLE_KEY: 'service', TELEGRAM_BOT_TOKEN: 'bot' };
let handler;
globalThis.Deno = { env: { get: (key) => env[key] }, serve: (value) => { handler = value; } };
const load = async (name) => {
  await import(`../../supabase/functions/${name}/index.ts`);
  return handler;
};
const sendTest = await load('telegram-alerts');
const otp = await load('telegram-otp');

let links;
let writes;
let sent;
test.beforeEach(() => {
  links = { alice: 111, bob: 222 };
  writes = [];
  sent = [];
  globalThis.fakeDb = {
    auth: { getUser: async (token) => ({ data: { user: token in { alice: 1, bob: 1, carol: 1 } ? { id: token } : null } }) },
    from: (table) => {
      let userId;
      const query = {
        select: () => query,
        eq: (key, value) => { if (key === 'user_id') userId = value; return query; },
        maybeSingle: async () => ({
          data: table === 'telegram_links' && links[userId] ? { telegram_chat_id: links[userId] } : null, error: null,
        }),
        then: (resolve) => resolve({ data: null, error: null }),
      };
      for (const kind of ['insert', 'update', 'upsert', 'delete']) {
        query[kind] = (value) => { writes.push({ table, kind, value }); return query; };
      }
      return query;
    },
  };
  globalThis.fetch = async (url, options) => {
    sent.push(JSON.parse(options.body));
    return Response.json({ ok: true, result: { message_id: 7 } });
  };
});

const post = (handle, body, token) => handle(new Request('http://fn.test/', {
  method: 'POST', body: JSON.stringify(body), headers: token ? { Authorization: `Bearer ${token}` } : {},
}));

test('a test alert needs a signed-in user with a linked chat', async () => {
  assert.equal((await post(sendTest, { telegram_chat_id: 222 })).status, 401);
  assert.equal((await post(sendTest, { telegram_chat_id: 222 }, 'publishable-key')).status, 401);
  assert.equal((await post(sendTest, { telegram_chat_id: 222 }, 'carol')).status, 409);
  assert.deepEqual(sent, []);
});

test('the request cannot choose the recipient or the text', async () => {
  const response = await post(sendTest, {
    telegram_chat_id: 222, movie: 'Fake movie', bookableUrl: 'https://evil.test', is_test: false,
  }, 'alice');
  assert.equal(response.status, 200);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].chat_id, 111);
  assert.doesNotMatch(sent[0].text, /Fake movie|evil\.test/);
});

test('a chat cannot be linked by typing its id, and its owner is not revealed', async () => {
  for (const action of ['connect_manual', 'connect']) {
    const response = await post(otp, { action, telegram_chat_id: 222 }, 'carol');
    assert.equal(response.status, 410);
    assert.doesNotMatch(await response.text(), /@|bob/);
  }
  assert.deepEqual(writes, []);
});

test('the server still issues a six-digit code that expires in 15 minutes', async () => {
  const response = await post(otp, { action: 'generate' }, 'carol');
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.match(body.otp, /^[1-9]\d{5}$/);
  const row = writes.find(({ table, kind }) => table === 'telegram_otps' && kind === 'insert').value;
  assert.equal(row.otp_code, body.otp);
  assert.ok(Math.abs(Date.parse(row.expires_at) - Date.now() - 15 * 60_000) < 5000);
  assert.equal((await post(otp, { action: 'generate' }, 'alice')).status, 409);
});
