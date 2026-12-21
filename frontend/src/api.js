import { createClient } from '@supabase/supabase-js';
import { hasInterleavedSections } from './seatMapGeometry';
import axios from 'axios';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || 'https://nnctxsaqjrmpxswhxxbn.supabase.co';
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_N4VMUCUMFeTAB0PWN4FXXA_S4EAyp-Z';
const edgeFunctionsUrl = `${supabaseUrl}/functions/v1`;

export const supabase = createClient(supabaseUrl, supabaseAnonKey);
let recoveryUserId = null;
export const passwordRecoveryUser = () => recoveryUserId;
if (window.location.pathname === '/reset-password') {
  supabase.auth.onAuthStateChange((event, session) => {
    if (event === 'PASSWORD_RECOVERY') recoveryUserId = session?.user.id ?? null;
    if (event === 'SIGNED_OUT' || event === 'USER_UPDATED') recoveryUserId = null;
  });
}

const EF = axios.create({ baseURL: edgeFunctionsUrl });

// Edge Functions require an Authorization header: use the user's JWT when
// signed in, otherwise fall back to the anon/publishable key.
EF.interceptors.request.use(async (config) => {
  let token = supabaseAnonKey;
  try {
    const { data: { session } } = await supabase.auth.getSession();
    if (session?.access_token) token = session.access_token;
  } catch (_) { /* keep anon key */ }
  config.headers.Authorization = `Bearer ${token}`;
  config.headers.apikey = supabaseAnonKey;
  return config;
});

// ============================================
// Auth
// ============================================
const emailRedirectTo = 'https://movietracker.webuildin.tech/login';

export const auth = {
  signup: (email, password, name, offersByEmail = false) =>
    supabase.auth.signUp({ email, password, options: { data: { name, offers_by_email: offersByEmail }, emailRedirectTo } }),
  resendConfirmation: (email) =>
    supabase.auth.resend({ type: 'signup', email, options: { emailRedirectTo } }),
  login: (email, password) =>
    supabase.auth.signInWithPassword({ email, password }),
  me: () => supabase.auth.getUser(),
  signOut: () => supabase.auth.signOut(),
  requestPasswordReset: (email) => supabase.auth.resetPasswordForEmail(email.trim(), {
    redirectTo: 'https://movietracker.webuildin.tech/reset-password',
  }),
  getSession: () => supabase.auth.getSession(),
};

// ============================================
// Telegram (OTP + Status + Direct Link)
// ============================================
// Bot identity. The friendly Telegram first_name (BotFather `/setname`) is
// what we show in the UI; the @username is what a user actually taps to open
// the bot, so it only appears on links/buttons that open Telegram.
const BOT_DISPLAY_NAME = 'Movie_tracker';
const DEFAULT_BOT_NAME = 'Theatre_Movie_tracker_bot';

// Bot username read from the edge function (env-driven), cached for 10 min so
// the OTP polling loop doesn't hammer the function per page load.
let botNameCache = { name: null, at: 0 };

export const telegram = {
  // Generate OTP for connecting Telegram bot
  generateOtp: async () => {
    // One account ↔ one chat. Refuse here too, so the user reads
    // "disconnect first" instead of receiving a code they cannot use.
    const st = await telegram.status();
    if (st?.data?.connected) {
      throw new Error(
        `Already connected to chat ${st.data.link?.telegram_chat_id} — disconnect first to connect a different chat.`
      );
    }

    let efRefusal = null;
    try {
      const res = await EF.post('/telegram-otp', { action: 'generate' });
      if (res.data?.ok) {
        return { ...res.data, bot_display_name: res.data.bot_display_name || BOT_DISPLAY_NAME };
      }
      efRefusal = res.data?.error || 'Could not generate an OTP';
    } catch (err) {
      // A response means the function deliberately refused (409 already
      // connected, 401 not signed in) — never fall back past a refusal.
      if (err?.response) efRefusal = err.response.data?.error || 'Could not generate an OTP';
      // No response at all → function unreachable → use the fallback below.
    }
    if (efRefusal) throw new Error(efRefusal);

    // Fallback: direct Supabase insert if Edge Function is offline
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error('Please sign in to connect Telegram');

    const otpCode = Math.floor(100000 + Math.random() * 900000).toString();
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();

    await supabase
      .from('telegram_otps')
      .update({ is_used: true })
      .eq('user_id', user.id)
      .eq('is_used', false);

    const { error } = await supabase.from('telegram_otps').insert({
      user_id: user.id,
      otp_code: otpCode,
      expires_at: expiresAt,
      is_used: false,
    });

    if (error) throw error;

    return {
      ok: true,
      otp: otpCode,
      expires_at: expiresAt,
      bot_username: DEFAULT_BOT_NAME,
      bot_display_name: BOT_DISPLAY_NAME,
      telegram_url: `https://t.me/${DEFAULT_BOT_NAME}?start=${otpCode}`,
    };
  },

  // Check connection status.
  // The DATABASE decides connectivity (telegram_links row, else the profile's
  // chat id) — the edge function is only asked for the bot username. Asking
  // it first meant any auth/refresh hiccup answered `connected:false` and a
  // linked account flashed "disconnected" until the next reload.
  status: async () => {
    // Best-effort bot username, cached — never decides connectivity.
    let botUsername = botNameCache.name || DEFAULT_BOT_NAME;
    if (!botNameCache.name || Date.now() - botNameCache.at > 10 * 60 * 1000) {
      try {
        const res = await EF.post('/telegram-otp', { action: 'status' });
        if (res.data?.bot_username) {
          botUsername = res.data.bot_username;
          botNameCache = { name: res.data.bot_username, at: Date.now() };
        }
      } catch (_) { /* function offline — the constant below is verified correct */ }
    }
    const botDisplay = BOT_DISPLAY_NAME;

    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.user) {
        return { data: { connected: false, bot_username: botUsername, bot_display_name: botDisplay } };
      }
      const user = session.user;

      const [{ data: link }, { data: profile }] = await Promise.all([
        supabase.from('telegram_links').select('*').eq('user_id', user.id).maybeSingle(),
        supabase.from('profiles').select('telegram_chat_id, telegram_username').eq('id', user.id).maybeSingle(),
      ]);

      // The link row is authoritative. A profile-only chat id counts only
      // when no OTHER account owns that chat — one chat serves one account,
      // so a stale row left by an older build must not look connected.
      let chatId = link?.telegram_chat_id || null;
      let tgUsername = link?.telegram_username || null;
      if (!chatId && profile?.telegram_chat_id) {
        const { data: foreign } = await supabase
          .from('telegram_links')
          .select('user_id')
          .eq('telegram_chat_id', profile.telegram_chat_id)
          .neq('user_id', user.id)
          .maybeSingle();
        if (!foreign) {
          chatId = profile.telegram_chat_id;
          tgUsername = profile.telegram_username;
        }
      }

      // Self-heal: linking writes BOTH rows — rebuild whichever is missing so
      // the account can never look disconnected while the chat still receives
      // its alerts.
      if (chatId) {
        if (!link?.telegram_chat_id) {
          await supabase.from('telegram_links').upsert({
            user_id: user.id,
            telegram_chat_id: chatId,
            telegram_username: tgUsername,
            updated_at: new Date().toISOString(),
          }, { onConflict: 'user_id' });
        }
        if (!profile?.telegram_chat_id) {
          await supabase.from('profiles').update({
            telegram_chat_id: chatId,
            telegram_username: tgUsername,
          }).eq('id', user.id);
        }
      }

      return {
        data: {
          connected: !!chatId,
          bot_username: botUsername,
          bot_display_name: botDisplay,
          link: chatId
            ? {
                telegram_chat_id: chatId,
                telegram_username: tgUsername,
                connected_at: link?.connected_at || null,
              }
            : null,
        },
      };
    } catch (_) {
      return { data: { connected: false, bot_username: botUsername, bot_display_name: botDisplay } };
    }
  },

  // Watch connection state while a page is open. A /disconnect sent in
  // Telegram must flip the website UI on its own — pages poll cheaply (DB
  // read) every 10s while visible and immediately on tab focus, and get an
  // explicit `disconnected` event so they can tell the user what happened.
  watchStatus: (onChange, intervalMs = 10000) => {
    let prev = null;
    let alive = true;
    const tick = async () => {
      if (!alive || document.hidden) return;
      try {
        const res = await telegram.status();
        if (!alive) return;
        const next = res?.data || null;
        const dropped = !!prev?.connected && !next?.connected;
        prev = next;
        onChange(next, dropped ? 'disconnected' : null);
      } catch (_) { /* transient — next tick retries */ }
    };
    tick();
    const timer = setInterval(tick, intervalMs);
    const onFocus = () => tick();
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      alive = false;
      clearInterval(timer);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  },

  // Disconnect Telegram — clears the link, the profile and the chat id on
  // every alert, so the scanner stops sending immediately.
  disconnect: async () => {
    try {
      const res = await EF.post('/telegram-otp', { action: 'disconnect' });
      if (res.data) return res;
    } catch (_) {}

    const { data: { user } } = await supabase.auth.getUser();
    if (user) {
      await supabase.from('telegram_links').delete().eq('user_id', user.id);
      await supabase.from('profiles').update({
        telegram_chat_id: null,
        telegram_username: null,
      }).eq('id', user.id);
      await supabase.from('alerts').update({ telegram_chat_id: null }).eq('user_id', user.id);
    }
    return { data: { ok: true } };
  },

  // Manual chat ID connection — the backend's 1:1 rules are surfaced as-is.
  connect: async (data) => {
    try {
      const res = await EF.post('/telegram-otp', { action: 'connect_manual', ...data });
      if (res.data) return res;
    } catch (err) {
      // Deliberate refusal (already connected here / there) — show it.
      if (err?.response) throw new Error(err.response.data?.error || 'Could not connect Telegram');
      // Function unreachable → direct fallback below.
    }

    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error('Sign in required');

    const chatId = Number(data.telegram_chat_id);
    const username = data.telegram_username ? String(data.telegram_username).replace('@', '') : null;

    // Same 1:1 rules as the edge function (it may be offline).
    const { data: ownLink } = await supabase
      .from('telegram_links').select('telegram_chat_id').eq('user_id', user.id).maybeSingle();
    if (ownLink?.telegram_chat_id && Number(ownLink.telegram_chat_id) !== chatId) {
      throw new Error(`Already connected to chat ${ownLink.telegram_chat_id} — disconnect first to connect a different chat.`);
    }
    const { data: owner } = await supabase
      .from('telegram_links').select('user_id').eq('telegram_chat_id', chatId).neq('user_id', user.id).maybeSingle();
    if (owner) throw new Error('This chat is already connected to another MovieTracker account — ask them to send /disconnect first.');

    const { error } = await supabase.from('telegram_links').upsert({
      user_id: user.id,
      telegram_chat_id: chatId,
      telegram_username: username,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'user_id' });
    if (error) {
      throw new Error(
        error.code === '23505'
          ? 'This chat is already connected to another MovieTracker account — ask them to send /disconnect first.'
          : error.message
      );
    }

    await supabase.from('profiles').update({
      telegram_chat_id: chatId,
      telegram_username: username,
    }).eq('id', user.id);
    await supabase.from('alerts').update({ telegram_chat_id: chatId })
      .eq('user_id', user.id).is('telegram_chat_id', null);

    return { data: { ok: true, connected: true } };
  },

  // Send a test alert
  sendTestAlert: (telegram_chat_id) =>
    EF.post('/telegram-alerts', { telegram_chat_id, is_test: true }),

  sendAlert: (data) => EF.post('/telegram-alerts', data),
};

// ============================================
// Movies / Cities / Theaters
// ============================================
export const cities = (source, q) =>
  EF.post('/scrape-cities', { source, q: q || '' });

export const movies = (source, cityCode) =>
  EF.post('/scrape-movies', { source, city_code: cityCode });

export async function theaters(source, movieId, cityCode, opts = {}) {
  const request = {
    source,
    movie_id: movieId,
    city_code: cityCode,
    date: opts.date || null,
    slug: opts.slug || null,
    language: opts.language || null,
    alt_id: opts.altId || null,
    alt_slug: opts.altSlug || null,
  };
  if (import.meta.env.DEV && source === 'district') {
    try {
      return await axios.post('/local-seatfinder/scrape-theaters', request, { timeout: 25000 });
    } catch { /* Keep listings available from the hosted catalogue. */ }
  }
  return EF.post('/scrape-theaters', request);
}

export async function seatLayout(show, preferences, { signal } = {}) {
  const hasAmbiguousGeometry = (data) => show.platform === 'bookmyshow' &&
    Array.isArray(data?.rows) && hasInterleavedSections(data.rows);
  const request = {
    platform: show.platform, session_id: show.sid, city: show.city, date: show.date,
    venue_code: show.venueCode, event_code: show.eventCode, movie_title: show.movieTitle,
    district_context: show.districtContext, preferences,
  };
  if (import.meta.env.DEV && show.platform === 'district') {
    return axios.post('/local-seatfinder', request, { timeout: 7000, signal });
  }
  if (import.meta.env.DEV && show.platform === 'bookmyshow') {
    try {
      const local = await axios.post('/local-seatfinder', request, { timeout: 23000, signal });
      if (local.data?.available && !hasAmbiguousGeometry(local.data)) return local;
    } catch (error) {
      if (signal?.aborted) throw error;
      /* The hosted feed handles cases without a running local service. */
    }
  }
  const path = show.platform === 'bookmyshow' ? '/bookmyshow-seat-layout' : '/seat-layout';
  // The BMS layout function may retry once while the upstream show snapshot warms.
  const response = await EF.post(path, request, { timeout: show.platform === 'bookmyshow' ? 16000 : 7000, signal });
  return hasAmbiguousGeometry(response.data)
    ? { ...response, data: { available: false, reason: 'ambiguous_geometry' } }
    : response;
}

// ============================================
// Alerts — Works with or without login
// Syncs to Supabase when signed in
// ============================================
const LS_ALERTS = 'mt_alerts';

function lsAlerts() {
  try { return JSON.parse(localStorage.getItem(LS_ALERTS) || '[]'); } catch { return []; }
}
function saveLsAlerts(list) {
  localStorage.setItem(LS_ALERTS, JSON.stringify(list));
}

async function currentUser() {
  try {
    const { data: { user } } = await supabase.auth.getUser();
    return user || null;
  } catch { return null; }
}

export const alerts = {
  list: async () => {
    const user = await currentUser();
    if (user) {
      const { data, error } = await supabase
        .from('alerts')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false });
      if (!error) return { data, error: null };
    }
    // Signed out: local alerts
    const local = lsAlerts();
    return { data: local, error: null };
  },

  remove: async (id) => {
    if (String(id).startsWith('local_')) {
      saveLsAlerts(lsAlerts().filter((a) => String(a.id) !== String(id)));
      return { error: null };
    }
    const user = await currentUser();
    if (user) {
      const { error } = await supabase.from('alerts').delete().eq('id', id);
      return { error };
    }
    saveLsAlerts(lsAlerts().filter((a) => String(a.id) !== String(id)));
    return { error: null };
  },

  toggle: async (id, isActive) => {
    if (String(id).startsWith('local_')) {
      saveLsAlerts(lsAlerts().map((a) =>
        String(a.id) === String(id) ? { ...a, is_active: isActive } : a
      ));
      return { data: { is_active: isActive }, error: null };
    }
    const user = await currentUser();
    if (user) {
      const { data, error } = await supabase
        .from('alerts')
        .update({ is_active: isActive })
        .eq('id', id).select('is_active,status').single();
      return { data, error };
    }
    saveLsAlerts(lsAlerts().map((a) =>
      String(a.id) === String(id) ? { ...a, is_active: isActive } : a
    ));
    return { data: { is_active: isActive }, error: null };
  },

  check: () => EF.post('/check-alerts'),
};

// ============================================
// Admin (via Edge Function)
// ============================================
async function deliveryReport(userId, alertId) {
  const report = await supabase.rpc('admin_alert_delivery_report', {
    p_user_id: userId, p_alert_id: alertId,
  });
  if (!['PGRST202', '42883'].includes(report.error?.code)) return report;

  // Older environments can still export tracker history. The role check and
  // existing row policies apply, and the queries only read the chosen account.
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: { message: 'Sign in with a Superadmin account and try again.' } };
  const operator = await supabase.from('profiles').select('role').eq('id', user.id).maybeSingle();
  if (operator.data?.role !== 'superadmin') {
    return { error: { message: 'Superadmin access is required for this report.' } };
  }
  const profile = await supabase.from('profiles').select('email').eq('id', userId).maybeSingle();
  if (profile.error) return { error: profile.error };
  if (!profile.data) return { data: null, error: null };

  const alerts = [];
  let before = null;
  while (true) {
    let query = supabase.from('alerts')
      .select('id,movie_title,city_name,city_code,theater_name,language,target_date,created_at,status,source,last_notified_at')
      .eq('user_id', userId).order('id', { ascending: false }).limit(250);
    if (alertId != null) query = query.eq('id', alertId);
    if (before != null) query = query.lt('id', before);
    const { data, error } = await query;
    if (error) return { error };
    for (const row of data) {
      alerts.push({
        alert_id: row.id, movie: row.movie_title, city: row.city_name || row.city_code,
        theatre: row.theater_name, language: row.language, show_date: row.target_date,
        created_at: row.created_at, tracker_status: row.status,
        tracking_source: row.source, scanner_notified_at: row.last_notified_at,
        outcome: 'unverified',
      });
    }
    if (data.length < 250) return { data: { email: profile.data.email, alerts, legacy: true }, error: null };
    before = data.at(-1).id;
  }
}

export const admin = {
  users: () => supabase.from('profiles').select('*').order('created_at', { ascending: false }),
  setRole: (id, role) => supabase.from('profiles').update({ role }).eq('id', id).select('role').single(),
  alerts: () => EF.get('/admin-alerts'),
  health: () => EF.get('/admin-alerts', { params: { view: 'health' }, timeout: 10000 }),
  operations: () => EF.get('/admin-alerts', { params: { view: 'operations' }, timeout: 10000 }),
  paidCustomers: (after, limit) => supabase.rpc('admin_paid_customers', { p_after: after, p_limit: limit }),
  deliveryReport,
  toggleAlert: (id, isActive) =>
    supabase.from('alerts').update({ is_active: isActive }).eq('id', id).select('id,is_active,status').single(),
  removeAlert: (id) =>
    supabase.from('alerts').delete().eq('id', id).select('id').single(),
};

// ============================================
// Settings — public read, superadmin writes.
// Contact/legal pages and pricing read from here.
// ============================================
export const settings = {
  get: async () => {
    const { data, error } = await supabase.from('settings').select('key, value');
    if (error) return { data: null, error };
    const map = {};
    (data || []).forEach((r) => { map[r.key] = r.value; });
    return { data: map, error: null };
  },
  set: (key, value) =>
    supabase
      .from('settings')
      .upsert({ key, value, updated_at: new Date().toISOString() }, { onConflict: 'key' }),
};

// Uniform edge-function call: never throws, always { data, error }.
const ef = async (path, payload) => {
  try {
    const res = await EF.post(path, payload);
    return { data: res.data, error: null };
  } catch (err) {
    return { data: null, error: err.response?.data || { error: err.message || 'Request failed' } };
  }
};

// ============================================
// LIVE HYPE — homepage fan/visitor counters
// ============================================
export const hype = {
  stats: () => ef('/hype-stats', {}),
  heartbeat: (sessionId) => EF.post('/hype-stats', { session_id: sessionId, heartbeat_only: true }, { timeout: 8000 }),
};

// ============================================
// Checkout — plan slots and PayU payments.
// Every alert is created server-side: either against a plan slot or after
// PayU confirms the payment (pay first, alert created on success).
// ============================================
export const checkout = {
  quote: (movieTitle, couponCode) => ef('/checkout', { action: 'quote', movie_title: movieTitle, coupon_code: couponCode }),
  quotePlan: (couponCode, packageId) => ef('/checkout', { action: 'quote', subscription: true, coupon_code: couponCode, package_id: packageId }),
  // params: { product_type, movie_title?, alert?, coupon_code? }
  pay: (params) => ef('/checkout', { action: 'pay', gateway: 'razorpay', ...params }),
  useSlot: (alert) => ef('/checkout', { action: 'use_slot', alert }),
};

export const payments = {
  verify: (txnid) => ef('/payu-verify', { txnid }),
  verifyRazorpay: (proof) => ef('/verify-payment', proof),
  createRazorpayTest: () => ef('/razorpay-test', { action: 'create' }),
  verifyRazorpayTest: (proof) => ef('/razorpay-test', { action: 'verify', ...proof }),
};

export const emailCampaigns = (payload) => ef('/email-campaigns', payload);

export const plans = {
  cancel: (id) => supabase.rpc('cancel_tracker_plan', { p_id: id }),
};

// ============================================
// Account — "Delete my data"
// ============================================
export const account = {
  deleteMyData: () => ef('/delete-my-data', {}),
};

export default EF;
