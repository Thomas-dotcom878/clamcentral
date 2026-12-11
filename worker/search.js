// ============================================================
//  Site search: /api/search, the search log and the daily report
// ============================================================
//  • The index (public/_search/index.json) is made by
//    scripts/build-search-index.mjs. Visitors can't open it directly;
//    the Worker reads it and answers /api/search?q=...
//  • Every search is saved in the D1 database "clamcentral-search"
//    (binding SEARCH_DB): the words typed, how many results, which ones.
//  • Once a day (the cron in wrangler.jsonc) the Worker emails a report
//    to tom@clamcentral.com (binding REPORT_EMAIL), searches that found
//    nothing first.
//  • The same report is a web page at /api/search-report?key=...
//    where key is the REPORT_KEY secret (Worker → Settings → Variables and Secrets).
// ============================================================

const REPORT_FROM = 'search-report@clamcentral.com';
const MAX_RESULTS = 30;
const MAX_VIDEOS = 6;
const KEEP_LOG_DAYS = 400;

// ---------- words ----------
const STOP = new Set(
	('a an and are as at be but by do for from has have how i if in into is it its me my of on or our so ' +
		'that the their them then there these they this to us was we were what when where which who why will with you your ' +
		'about any can get some want need looking find please lesson lessons idea ideas kid kids children child').split(' '),
);
// Words like "lesson" and "kids" are on nearly every page; they're ignored
// unless they are the only words typed.

export function words(s) {
	return String(s || '')
		.toLowerCase()
		.normalize('NFKD')
		.replace(/[̀-ͯ]/g, '')
		.replace(/['’]s\b/g, '')
		.split(/[^a-z0-9]+/)
		.filter(Boolean)
		.map(stem);
}

function stem(w) {
	if (w.length <= 3 || /\d/.test(w)) return w;
	if (w.endsWith('ies') && w.length > 4) return w.slice(0, -3) + 'y';
	if (/(ches|shes|sses|xes|zes)$/.test(w)) return w.slice(0, -2);
	if (w.endsWith('s') && !/(ss|us|is)$/.test(w)) return w.slice(0, -1);
	return w;
}

// ---------- the index, loaded once per Worker instance ----------
let loaded = null;

async function getIndex(env, origin) {
	if (loaded) return loaded;
	const res = await env.ASSETS.fetch(new Request(origin + '/_search/index.json'));
	if (!res.ok) throw new Error('search index missing');
	const { items } = await res.json();
	const FIELDS = [
		['title', 6],
		['keywords', 5],
		['inPack', 2],
		['pageTitle', 1],
		['description', 2],
		['text', 1],
	];
	/** term -> Map(itemIndex -> weight) */
	const terms = new Map();
	items.forEach((it, i) => {
		for (const [field, weight] of FIELDS) {
			for (const t of words(it[field])) {
				let m = terms.get(t);
				if (!m) terms.set(t, (m = new Map()));
				m.set(i, (m.get(i) || 0) + weight);
			}
		}
	});
	loaded = { items, terms, vocab: [...terms.keys()] };
	return loaded;
}

// items that contain a query word (or a longer word starting with it: "bapt" → "baptism")
function postings(idx, q) {
	const exact = idx.terms.get(q);
	if (q.length < 4) return exact || new Map();
	const merged = new Map(exact || []);
	for (const t of idx.vocab) {
		if (t !== q && t.startsWith(q)) {
			for (const [i, w] of idx.terms.get(t)) merged.set(i, Math.max(merged.get(i) || 0, w * 0.7));
		}
	}
	return merged;
}

function score(idx, qwords, requireAll) {
	const n = idx.items.length;
	const scores = new Map();
	const hits = new Map();
	for (const q of qwords) {
		const p = postings(idx, q);
		const idf = Math.log(1 + n / (1 + p.size));
		for (const [i, w] of p) {
			scores.set(i, (scores.get(i) || 0) + idf * (w / (w + 3)) * 4);
			hits.set(i, (hits.get(i) || 0) + 1);
		}
	}
	const need = requireAll ? qwords.length : 1;
	return [...scores].filter(([i]) => hits.get(i) >= need).map(([i, s]) => [i, s * (hits.get(i) / qwords.length)]);
}

// ---------- search ----------
export async function search(env, origin, query) {
	const idx = await getIndex(env, origin);
	let qwords = [...new Set(words(query))];
	const meaningful = qwords.filter((w) => !STOP.has(w));
	if (meaningful.length) qwords = meaningful;
	if (!qwords.length) return { query, results: [], videos: [], close: false };

	let found = score(idx, qwords, true);
	let close = false;
	if (!found.length && qwords.length > 1) {
		found = score(idx, qwords, false);
		close = found.length > 0;
	}
	found.sort((a, b) => b[1] - a[1]);

	// One result per pack, single PDF (also each PDF inside a pack) or page.
	const groups = new Map();
	const videos = [];
	for (const [i, s] of found) {
		const it = idx.items[i];
		if (it.type === 'video') {
			if (videos.length < MAX_VIDEOS) videos.push({ title: it.title, url: it.url, thumb: it.thumb, channel: it.channel });
			continue;
		}
		const key = it.type === 'page' ? 'page:' + it.url : it.type === 'file' ? 'file:' + it.download + '/' + it.file : 'dl:' + it.download;
		if (groups.has(key)) continue;
		groups.set(key, {
			type: it.type === 'page' ? 'page' : it.type === 'file' || /\.pdf$/i.test(it.download || '') ? 'pdf' : 'pack',
			title: it.title,
			url: it.url,
			inPack: it.type === 'file' ? it.inPack : undefined,
			page: it.type === 'page' ? undefined : it.page,
			pageTitle: it.type === 'page' ? undefined : it.pageTitle,
			score: s,
			snippet: snippet(it.type === 'page' ? it.description || it.text || '' : it.text || '', qwords),
		});
	}
	const results = [...groups.values()]
		.sort((a, b) => b.score - a.score)
		.slice(0, MAX_RESULTS)
		.map(({ score, ...r }) => r);
	return { query, results, videos, close };
}

function snippet(text, qwords) {
	const clean = text.replace(/Copyright ©[^.]*\.( All rights reserved\.)?( This file is [^.]*\.pdf\.?)?/gi, ' ').replace(/\s+/g, ' ').trim();
	if (!clean) return '';
	const lower = clean.toLowerCase();
	let at = -1;
	for (const q of qwords) {
		const k = lower.search(new RegExp('\\b' + q.replace(/[^a-z0-9]/g, '')));
		if (k >= 0 && (at < 0 || k < at)) at = k;
	}
	const start = Math.max(0, (at < 0 ? 0 : at) - 60);
	return (start > 0 ? '…' : '') + clean.slice(start, start + 200).trim() + (start + 200 < clean.length ? '…' : '');
}

// ---------- /api/search ----------
export async function handleSearch(request, env, ctx) {
	const url = new URL(request.url);
	const q = (url.searchParams.get('q') || '').trim().slice(0, 200);
	if (!q) return json({ query: '', results: [], videos: [] });
	let out;
	try {
		out = await search(env, url.origin, q);
	} catch (e) {
		return json({ error: 'Search is not available right now.' }, 503);
	}
	if (url.searchParams.get('log') !== '0' && !isBot(request)) ctx.waitUntil(logSearch(env, out));
	return json(out, 200, 'public, max-age=300');
}

function isBot(request) {
	const ua = request.headers.get('user-agent') || '';
	return !ua || /bot|crawl|spider|slurp|preview|headless|curl|wget|python|monitor/i.test(ua);
}

// ---------- the log (D1) ----------
let tableReady = false;
async function db(env) {
	if (!env.SEARCH_DB) return null;
	if (!tableReady) {
		await env.SEARCH_DB.batch([
			env.SEARCH_DB.prepare(
				'CREATE TABLE IF NOT EXISTS searches (id INTEGER PRIMARY KEY, at TEXT NOT NULL, query TEXT NOT NULL, results INTEGER NOT NULL, close INTEGER NOT NULL DEFAULT 0, names TEXT NOT NULL, videos TEXT NOT NULL)',
			),
			env.SEARCH_DB.prepare('CREATE INDEX IF NOT EXISTS searches_at ON searches(at)'),
		]);
		tableReady = true;
	}
	return env.SEARCH_DB;
}

async function logSearch(env, out) {
	try {
		const d = await db(env);
		if (!d) return;
		await d
			.prepare('INSERT INTO searches (at, query, results, close, names, videos) VALUES (?, ?, ?, ?, ?, ?)')
			.bind(
				new Date().toISOString(),
				out.query.toLowerCase().replace(/\s+/g, ' '),
				out.close ? 0 : out.results.length,
				out.close ? out.results.length : 0,
				JSON.stringify(out.results.map((r) => (r.inPack ? `${r.title} (in ${r.inPack})` : r.title))),
				JSON.stringify(out.videos.map((v) => v.title)),
			)
			.run();
	} catch (e) {
		console.log('search log failed', e);
	}
}

// ---------- the report ----------
async function reportData(env, sinceIso) {
	const d = await db(env);
	if (!d) return null;
	const { results: rows } = await d
		.prepare(
			'SELECT query, COUNT(*) AS times, MAX(results) AS results, MAX(close) AS close, MAX(names) AS names, MAX(videos) AS videos FROM searches WHERE at >= ? GROUP BY query ORDER BY (MAX(results) = 0) DESC, COUNT(*) DESC, query',
		)
		.bind(sinceIso)
		.all();
	return rows.map((r) => ({ ...r, names: JSON.parse(r.names), videos: JSON.parse(r.videos) }));
}

function reportText(rows, label) {
	const none = rows.filter((r) => r.results === 0);
	const some = rows.filter((r) => r.results > 0);
	const total = rows.reduce((n, r) => n + r.times, 0);
	const line = (r) =>
		`"${r.query}"${r.times > 1 ? ` (${r.times} times)` : ''}: ${r.results} result${r.results === 1 ? '' : 's'}` +
		(r.results ? ' - ' + r.names.join('; ') : r.close ? ` (${r.close} close matches shown: ${r.names.join('; ')})` : '') +
		(r.videos.length ? ` | videos: ${r.videos.join('; ')}` : '');
	return [
		`CLAMcentral searches, ${label}`,
		`${total} searches, ${rows.length} different, ${none.length} found nothing.`,
		'',
		`FOUND NOTHING (${none.length})`,
		...(none.length ? none.map(line) : ['(none)']),
		'',
		`FOUND RESULTS (${some.length})`,
		...(some.length ? some.map(line) : ['(none)']),
	].join('\n');
}

function reportHtml(rows, label) {
	const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
	const none = rows.filter((r) => r.results === 0);
	const some = rows.filter((r) => r.results > 0);
	const total = rows.reduce((n, r) => n + r.times, 0);
	const table = (list) =>
		list.length
			? '<table cellpadding="6" style="border-collapse:collapse;font:14px Arial,sans-serif"><tr style="background:#eee"><th align="left">Search</th><th>Times</th><th>Results</th><th align="left">What it found</th></tr>' +
				list
					.map(
						(r) =>
							`<tr style="border-top:1px solid #ddd"><td><b>${esc(r.query)}</b></td><td align="center">${r.times}</td><td align="center">${r.results}</td><td>${
								r.results ? esc(r.names.join('; ')) : r.close ? '<i>Close matches shown: ' + esc(r.names.join('; ')) + '</i>' : ''
							}${r.videos.length ? '<br><span style="color:#666">Videos: ' + esc(r.videos.join('; ')) + '</span>' : ''}</td></tr>`,
					)
					.join('') +
				'</table>'
			: '<p>(none)</p>';
	return `<div style="font:15px Arial,sans-serif"><h2>CLAMcentral searches, ${esc(label)}</h2><p>${total} searches, ${rows.length} different, <b>${none.length} found nothing</b>.</p><h3 style="color:#b00">Found nothing (${none.length})</h3>${table(none)}<h3>Found results (${some.length})</h3>${table(some)}</div>`;
}

// Daily email (called by the cron trigger)
export async function dailyReport(env) {
	const since = new Date(Date.now() - 24 * 3600 * 1000);
	const rows = await reportData(env, since.toISOString());
	if (!rows) return;
	const d = await db(env);
	await d.prepare('DELETE FROM searches WHERE at < ?').bind(new Date(Date.now() - KEEP_LOG_DAYS * 86400000).toISOString()).run();
	if (!env.REPORT_EMAIL) {
		console.log('REPORT_EMAIL binding missing; report not sent');
		return;
	}
	const none = rows.filter((r) => r.results === 0).length;
	const label = 'last 24 hours';
	await env.REPORT_EMAIL.send({
		from: { email: REPORT_FROM, name: 'CLAMcentral Search' },
		to: 'tom@clamcentral.com',
		subject: rows.length ? `Search report: ${rows.length} searches, ${none} found nothing` : 'Search report: no searches yesterday',
		text: reportText(rows, label),
		html: reportHtml(rows, label),
	});
}

// /api/search-report?key=...&days=7
export async function handleReport(request, env) {
	const url = new URL(request.url);
	if (!env.REPORT_KEY || url.searchParams.get('key') !== env.REPORT_KEY) return new Response('Not found', { status: 404 });
	const days = Math.min(365, Math.max(1, Number(url.searchParams.get('days')) || 7));
	const rows = await reportData(env, new Date(Date.now() - days * 86400000).toISOString());
	if (!rows) return new Response('The search log (SEARCH_DB) is not set up.', { status: 503 });
	const label = `last ${days} day${days === 1 ? '' : 's'}`;
	return new Response(`<!doctype html><meta charset="utf-8"><meta name="robots" content="noindex"><title>Search report</title><body style="margin:24px">${reportHtml(rows, label)}<p style="font:13px Arial;color:#666">Show: <a href="?key=${encodeURIComponent(env.REPORT_KEY)}&days=1">1 day</a> · <a href="?key=${encodeURIComponent(env.REPORT_KEY)}&days=7">7 days</a> · <a href="?key=${encodeURIComponent(env.REPORT_KEY)}&days=30">30 days</a></p></body>`, {
		headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' },
	});
}

function json(obj, status = 200, cache = 'no-store') {
	return new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json', 'cache-control': cache } });
}
