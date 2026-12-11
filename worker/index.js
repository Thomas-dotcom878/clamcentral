// Serves the download files (ZIPs, PDFs, etc.) from the R2 bucket "clamcentral-files".
// Website pages and images are served first by Cloudflare's static assets;
// this code only runs when a path isn't part of the website itself,
// e.g. /all-access/new-testament/clambake-curriculum-1nt.zip
import { handleSearch, handleReport, dailyReport } from './search.js';

export default {
  async fetch(request, env, ctx) {
    const url0 = new URL(request.url);
    if (url0.pathname === '/api/donate') return donate(request, env);
    if (url0.pathname === '/api/search') return handleSearch(request, env, ctx);
    if (url0.pathname === '/api/search-report') return handleReport(request, env);
    // The search index is read by the Worker only, not downloadable by visitors.
    if (url0.pathname.startsWith('/_search/')) return notFound();
    const moved = redirectFor(url0.pathname);
    if (moved) return Response.redirect(new URL(moved, url0.origin).toString(), 301);
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Method not allowed', { status: 405 });
    }
    const url = new URL(request.url);
    const key = decodeURIComponent(url.pathname.slice(1));
    if (!key || key.endsWith('/')) return notFound();

    if (request.method === 'HEAD') {
      const head = await env.FILES.head(key);
      if (!head) return notFound();
      const headers = baseHeaders(head);
      headers.set('content-length', String(head.size));
      return new Response(null, { headers });
    }

    const obj = await env.FILES.get(key, { range: request.headers, onlyIf: request.headers });
    if (!obj) return notFound();
    const headers = baseHeaders(obj);
    if (!('body' in obj)) return new Response(null, { status: 304, headers });

    let status = 200;
    if (request.headers.has('range') && obj.range) {
      const offset = obj.range.offset ?? obj.size - obj.range.suffix;
      const length = obj.range.length ?? obj.size - offset;
      headers.set('content-range', `bytes ${offset}-${offset + length - 1}/${obj.size}`);
      status = 206;
    }
    return new Response(obj.body, { status, headers });
  },

  // Daily search report email (time set in wrangler.jsonc "triggers")
  async scheduled(event, env, ctx) {
    ctx.waitUntil(dailyReport(env));
  },
};

function baseHeaders(obj) {
  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  headers.set('etag', obj.httpEtag);
  headers.set('accept-ranges', 'bytes');
  headers.set('cache-control', 'public, max-age=86400');
  return headers;
}

function notFound() {
  return new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain' } });
}

// ------------------------------------------------------------------
// Donations (Stripe). Called by the donation pop-up on the website.
// Needs, in Cloudflare (Worker → Settings → Variables and Secrets):
//   STRIPE_SECRET_KEY       (Secret)  sk_test_... or sk_live_...
//   STRIPE_MONTHLY_PRODUCT  (set in wrangler.jsonc) prod_... used for monthly gifts
// ------------------------------------------------------------------
async function donate(request, env) {
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  if (!env.STRIPE_SECRET_KEY) return json({ error: 'Online donations are being set up. Please check back soon!' }, 503);
  let body;
  try { body = await request.json(); } catch { return json({ error: 'Bad request' }, 400); }
  const amount = Math.round(Number(body.amount));
  const email = String(body.email || '').trim().slice(0, 200);
  const name = String(body.name || '').trim().slice(0, 200);
  const frequency = body.frequency === 'monthly' ? 'monthly' : body.frequency === 'once' ? 'once' : null;
  if (!frequency) return json({ error: 'Please choose "One-time Gift" or "Monthly support".' }, 400);
  if (!(amount >= 100 && amount <= 1000000)) return json({ error: 'Please enter an amount between $1 and $10,000.' }, 400);
  if (!/^\S+@\S+\.\S+$/.test(email) || !name) return json({ error: 'Please enter your name and email address.' }, 400);

  try {
    const customer = await stripe(env, 'customers', { email, name, description: 'CLAMcentral donor' });
    if (frequency === 'once') {
      const pi = await stripe(env, 'payment_intents', {
        amount, currency: 'usd', customer: customer.id, receipt_email: email,
        description: 'One-time donation to CLAMcentral',
        'payment_method_types[]': 'card',
        'metadata[donation]': 'one-time',
      });
      return json({ clientSecret: pi.client_secret });
    }
    if (!env.STRIPE_MONTHLY_PRODUCT || env.STRIPE_MONTHLY_PRODUCT.includes('REPLACE_ME')) {
      return json({ error: 'Monthly support is being set up. Please choose a one-time gift for now.' }, 503);
    }
    const sub = await stripe(env, 'subscriptions', {
      customer: customer.id,
      'items[0][price_data][currency]': 'usd',
      'items[0][price_data][product]': env.STRIPE_MONTHLY_PRODUCT,
      'items[0][price_data][unit_amount]': amount,
      'items[0][price_data][recurring][interval]': 'month',
      payment_behavior: 'default_incomplete',
      'payment_settings[save_default_payment_method]': 'on_subscription',
      'payment_settings[payment_method_types][]': 'card',
      description: 'Monthly support for CLAMcentral',
      'metadata[donation]': 'monthly',
      'expand[]': 'latest_invoice.payment_intent',
    });
    return json({ clientSecret: sub.latest_invoice.payment_intent.client_secret });
  } catch (e) {
    return json({ error: e.message || 'Something went wrong. Please try again.' }, 502);
  }
}

async function stripe(env, path, params) {
  const res = await fetch('https://api.stripe.com/v1/' + path, {
    method: 'POST',
    headers: {
      authorization: 'Bearer ' + env.STRIPE_SECRET_KEY,
      'content-type': 'application/x-www-form-urlencoded',
      'Stripe-Version': '2024-06-20',
    },
    body: new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)])),
  });
  const data = await res.json();
  if (!res.ok) throw new Error((data.error && data.error.message) || 'Payment service error');
  return data;
}

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
}

// ------------------------------------------------------------------
// Old WordPress addresses -> their new homes (permanent redirects).
// Only used for addresses that are not a page or file on the new site.
// ------------------------------------------------------------------
const REDIRECTS = {
  '/privacy-policy': '/privacy/',
  '/terms-and-conditions': '/terms/',
  '/contact': '/support/',
  '/contact-us': '/support/',
  '/clamcentral-regulars': '/newsletter/',
  '/80-weeks': '/sunday-school-ideas/',
  '/my/donation': '/donate/',
  '/home': '/',
  '/blog': '/',
  '/feed': '/',
  '/comments/feed': '/',
  '/wp-admin': '/',
  '/wp-login.php': '/',
  '/shop': '/donate/',
  '/checkout': '/donate/',
  '/cart': '/donate/',
  '/dashboard': '/',
  '/customer-dashboard': '/',
  '/order-confirmation': '/',
  '/saved-items': '/',
  '/login': '/',
  '/account': '/',
};

function redirectFor(pathname) {
  const p = pathname.toLowerCase().replace(/\/+$/, '') || '/';
  if (REDIRECTS[p]) return REDIRECTS[p];
  if (p.startsWith('/my/')) return '/donate/';          // other old SureCart pages
  if (p.startsWith('/wp-admin/') || p.startsWith('/wp-json')) return '/';
  if (/^\/(category|tag|author)\//.test(p)) return '/';   // old WordPress archive pages
  if (/^\/\d{4}\/\d{2}\//.test(p)) return '/';             // old dated blog URLs
  return null;
}
