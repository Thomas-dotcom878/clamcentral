// ============================================================
//  Builds the site search index: public/_search/index.json
// ============================================================
//  Run it after adding or changing downloads or videos:
//
//    npm run build            (builds the site into dist/)
//    npm run search-index     (reads dist/, the downloads and YouTube)
//
//  Then commit public/_search/index.json and deploy as usual.
//
//  What goes into the index:
//   • every public page of the site (title, description, text)
//   • every .zip and .pdf linked from a public page, with the text
//     of every PDF inside it. Results point to the PAGE that offers
//     the download, never to the file itself, so sign-up pages stay
//     in charge of their downloads. Files linked only from noindex
//     (thank-you) pages are left out.
//   • the videos of the YouTube channels in YOUTUBE_CHANNELS
//     (title + description). Needs a YouTube Data API key in the
//     YOUTUBE_API_KEY environment variable; without one, videos
//     are skipped and the rest of the index is still built.
//   • extra search words from src/data/search-keywords.json
//
//  Options:
//    --files <folder>   read downloads from a local copy of the R2
//                       bucket instead of www.clamcentral.com
//                       (e.g. <folder>/bla-packs/board-games-pack-vol-2.zip)
// ============================================================

import { readdir, readFile, writeFile, mkdir, mkdtemp, copyFile, rm } from 'node:fs/promises';
import { existsSync, createWriteStream } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { extractText, getDocumentProxy } from 'unpdf';

const SITE = 'https://www.clamcentral.com';
const YOUTUBE_CHANNELS = ['@TheObjectLessonsChannel'];
const MAX_TEXT = 20000; // characters of text kept per file / page

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const out = join(root, 'public', '_search', 'index.json');
const args = process.argv.slice(2);
const filesDir = args.includes('--files') ? args[args.indexOf('--files') + 1] : null;

if (!existsSync(dist)) {
	console.error('dist/ is missing. Run "npm run build" first.');
	process.exit(1);
}

// ---------- small HTML helpers ----------
const decode = (s) =>
	s
		.replace(/&nbsp;/g, ' ')
		.replace(/&amp;/g, '&')
		.replace(/&lt;/g, '<')
		.replace(/&gt;/g, '>')
		.replace(/&quot;/g, '"')
		.replace(/&#39;|&#x27;|&rsquo;|&lsquo;/g, "'")
		.replace(/&ldquo;|&rdquo;/g, '"')
		.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));
const stripTags = (s) => decode(s.replace(/<(script|style|svg)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' '));
const squash = (s) => s.replace(/\s+/g, ' ').trim();
const clip = (s) => (s.length > MAX_TEXT ? s.slice(0, MAX_TEXT) : s);
const fileTitle = (name) => name.replace(/\.[a-z0-9]+$/i, '').replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();

// ---------- 1. pages and the downloads they link to ----------
async function htmlFiles(folder) {
	const list = [];
	for (const e of await readdir(folder, { withFileTypes: true })) {
		const p = join(folder, e.name);
		if (e.isDirectory()) list.push(...(await htmlFiles(p)));
		else if (e.name === 'index.html') list.push(p);
	}
	return list;
}

const pages = [];
/** download path -> { pages: Set<pageUrl>, labels: Set<string>, hidden: boolean } */
const downloads = new Map();

for (const file of await htmlFiles(dist)) {
	const html = await readFile(file, 'utf8');
	const rel = file.slice(dist.length).replace(/\\/g, '/').replace(/index\.html$/, '');
	const hidden = /<meta name="robots" content="noindex"/.test(html);
	const title = squash(decode((html.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || rel)).replace(/\s*[-|]\s*clamcentral\.com$/i, '');
	const description = squash(decode((html.match(/<meta name="description" content="([^"]*)"/) || [])[1] || ''));
	const main = (html.match(/<main[\s\S]*?<\/main>/) || [html])[0];

	if (!hidden && rel !== '/search/') {
		pages.push({ type: 'page', title, url: rel, description, text: clip(squash(stripTags(main))) });
	}
	for (const m of main.matchAll(/<a\b[^>]*href="([^"]+\.(?:zip|pdf))"[^>]*>([\s\S]*?)<\/a>/gi)) {
		let href = decode(m[1]);
		if (href.startsWith(SITE)) href = href.slice(SITE.length);
		if (!href.startsWith('/')) continue; // files on other websites
		const d = downloads.get(href) || { pages: new Set(), hiddenPages: new Set(), labels: new Set() };
		(hidden ? d.hiddenPages : d.pages).add(rel);
		let label = squash(stripTags(m[2]));
		if (!label || /click here|download/i.test(label)) {
			// a plain "DOWNLOAD" link: use the heading and words just above it
			const before = main.slice(Math.max(0, m.index - 1500), m.index);
			const heads = [...before.matchAll(/<h[1-4]\b[^>]*>([\s\S]*?)<\/h[1-4]>/gi)];
			const h = heads[heads.length - 1];
			label = h ? squash(stripTags(h[1])) : '';
			if (h) d.context = squash(stripTags(before.slice(h.index + h[0].length)));
		}
		label = label.replace(/^latest\s+/i, '').replace(/\s+-\s+(zipped folder|pdf file)$/i, '');
		if (label) d.labels.add(label);
		d.pageTitles = d.pageTitles || new Map();
		d.pageTitles.set(rel, title);
		downloads.set(href, d);
	}
}

// ---------- 2. text of every PDF in every download ----------
// Each download is saved to a temporary folder; zips are unpacked there with
// the "unzip" program (zips can be bigger than memory allows).
//
// PDFs inside zips: when R2 upload keys are set (R2_ACCESS_KEY_ID,
// R2_SECRET_ACCESS_KEY, R2_ACCOUNT_ID), each unpacked pack is copied to the
// R2 bucket under pdfs/<zip address without .zip>/..., e.g.
//   /pdfs/bla-packs/board-games-pack-vol-2/Board Games 2 - Faith.pdf
// so search results can open a single PDF. Unchanged files are skipped.
const BUCKET = 'clamcentral-files';
const r2 = process.env.R2_ACCESS_KEY_ID && process.env.R2_SECRET_ACCESS_KEY && process.env.R2_ACCOUNT_ID;
const work = await mkdtemp(join(tmpdir(), 'search-index-'));

async function saveDownload(href, dest) {
	if (filesDir) {
		const p = join(filesDir, ...decodeURI(href).split('/').filter(Boolean));
		if (!existsSync(p)) return false;
		await copyFile(p, dest);
		return true;
	}
	const res = await fetch(SITE + encodeURI(decodeURI(href)));
	if (!res.ok || !res.body) return false;
	await pipeline(Readable.fromWeb(res.body), createWriteStream(dest));
	return true;
}

async function pdfText(bytes) {
	try {
		const pdf = await getDocumentProxy(bytes);
		const { text } = await extractText(pdf, { mergePages: true });
		return squash(text);
	} catch {
		return '';
	}
}

async function pdfFiles(folder, prefix = '') {
	const list = [];
	for (const e of await readdir(join(folder, prefix), { withFileTypes: true })) {
		const rel = prefix ? prefix + '/' + e.name : e.name;
		if (e.isDirectory()) {
			if (e.name !== '__MACOSX') list.push(...(await pdfFiles(folder, rel)));
		} else if (/\.pdf$/i.test(e.name) && !e.name.startsWith('._')) list.push(rel);
	}
	return list.sort();
}

// Address of a single PDF from a zip: pdfs/<zip address without .zip>/<path in zip>,
// leaving out a top folder that just repeats the zip's name.
function pdfAddress(zipHref, entry, entries) {
	const base = '/pdfs' + decodeURI(zipHref).replace(/\.zip$/i, '');
	const top = entry.split('/')[0];
	const allInTop = entries.every((e) => e.startsWith(top + '/'));
	return base + '/' + (allInTop ? entry.slice(top.length + 1) : entry);
}

const items = [...pages];
const problems = [];
let pdfCount = 0;
let uploaded = 0;

for (const [href, d] of [...downloads].sort()) {
	if (d.pages.size === 0) {
		problems.push(`left out (only on thank-you pages): ${href}`);
		continue;
	}
	const fileName = decodeURI(href).split('/').pop();
	const saved = join(work, 'download');
	if (!(await saveDownload(href, saved))) {
		problems.push(`could not open: ${href}`);
		continue;
	}
	const pageUrl = [...d.pages][0];
	const base = { page: pageUrl, pageTitle: d.pageTitles.get(pageUrl), download: fileName };
	const label = [...d.labels].join(' / ');
	const title = label || fileTitle(fileName);

	if (/\.pdf$/i.test(href)) {
		pdfCount++;
		const text = await pdfText(new Uint8Array(await readFile(saved)));
		if (text.split(' ').length < 20) problems.push(`little or no text (scanned or picture-only?): ${href}`);
		// a single PDF: the result opens it directly
		items.push({ type: 'download', title, url: href, ...base, text: clip([d.context, text].filter(Boolean).join(' ')) });
		await rm(saved, { force: true });
		continue;
	}

	// a zip: one entry for the pack (opens its page), one for each PDF in it
	const unpacked = join(work, 'unpacked');
	await rm(unpacked, { recursive: true, force: true });
	const un = spawnSync('unzip', ['-qq', '-o', saved, '*.pdf', '*.PDF', '-x', '__MACOSX/*', '-d', unpacked], { encoding: 'utf8' });
	await rm(saved, { force: true });
	if (un.status !== 0 && un.status !== 11 && un.status !== 1) {
		problems.push(`could not unzip: ${href} (${(un.stderr || '').trim().split('\n')[0]})`);
		continue;
	}
	const names = existsSync(unpacked) ? await pdfFiles(unpacked) : [];
	items.push({
		type: 'download',
		title,
		url: pageUrl,
		...base,
		text: clip([d.context, names.map((n) => fileTitle(n.split('/').pop())).join(' · ')].filter(Boolean).join(' ')),
	});

	let linkable = false;
	if (r2 && names.length) {
		// copy this pack's PDFs to R2 (aws s3 sync skips files already there)
		const top = names[0].split('/')[0];
		const allInTop = names.every((e) => e.startsWith(top + '/'));
		const from = allInTop ? join(unpacked, top) : unpacked;
		const up = spawnSync(
			'aws',
			['s3', 'sync', from, `s3://${BUCKET}${'/pdfs' + decodeURI(href).replace(/\.zip$/i, '')}/`, '--exclude', '*', '--include', '*.pdf', '--include', '*.PDF', '--content-type', 'application/pdf', '--only-show-errors', '--endpoint-url', `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`],
			{ encoding: 'utf8', env: { ...process.env, AWS_ACCESS_KEY_ID: process.env.R2_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY: process.env.R2_SECRET_ACCESS_KEY, AWS_DEFAULT_REGION: 'auto', AWS_REQUEST_CHECKSUM_CALCULATION: 'when_required', AWS_RESPONSE_CHECKSUM_VALIDATION: 'when_required' } },
		);
		if (up.status === 0) {
			linkable = true;
			uploaded += names.length;
		} else problems.push(`could not copy PDFs to R2: ${href} (${(up.stderr || up.error?.message || '').trim().split('\n')[0]})`);
	} else if (!r2 && names.length && !filesDir) {
		// no upload keys: link single PDFs only if they are already on the site
		const res = await fetch(SITE + encodeURI(pdfAddress(href, names[0], names)), { method: 'HEAD' }).catch(() => null);
		linkable = !!res?.ok;
	}

	for (const name of names) {
		pdfCount++;
		const text = await pdfText(new Uint8Array(await readFile(join(unpacked, name))));
		const short = name.split('/').pop();
		if (text.split(' ').length < 20) problems.push(`little or no text (scanned or picture-only?): ${href} → ${short}`);
		items.push({
			type: 'file',
			title: fileTitle(short),
			url: linkable ? pdfAddress(href, name, names) : pageUrl,
			...base,
			inPack: title,
			file: short,
			text: clip(text),
		});
	}
	await rm(unpacked, { recursive: true, force: true });
}
await rm(work, { recursive: true, force: true });

// ---------- 3. YouTube videos ----------
const key = process.env.YOUTUBE_API_KEY;
let videoCount = 0;
if (!key) {
	problems.push('videos skipped: set YOUTUBE_API_KEY to include YouTube videos');
} else {
	const yt = async (path, params) => {
		const url = new URL('https://www.googleapis.com/youtube/v3/' + path);
		for (const [k, v] of Object.entries({ ...params, key })) url.searchParams.set(k, v);
		const res = await fetch(url);
		if (!res.ok) throw new Error(`YouTube ${path}: ${res.status} ${await res.text()}`);
		return res.json();
	};
	for (const handle of YOUTUBE_CHANNELS) {
		const ch = await yt('channels', { part: 'contentDetails,snippet', forHandle: handle });
		const channel = ch.items?.[0];
		if (!channel) {
			problems.push(`YouTube channel not found: ${handle}`);
			continue;
		}
		const uploads = channel.contentDetails.relatedPlaylists.uploads;
		let pageToken = '';
		do {
			const pl = await yt('playlistItems', { part: 'snippet', playlistId: uploads, maxResults: '50', ...(pageToken && { pageToken }) });
			for (const it of pl.items || []) {
				const s = it.snippet;
				const id = s.resourceId?.videoId;
				if (!id || s.title === 'Private video' || s.title === 'Deleted video') continue;
				videoCount++;
				items.push({
					type: 'video',
					title: s.title,
					url: 'https://www.youtube.com/watch?v=' + id,
					channel: channel.snippet.title,
					thumb: `https://i.ytimg.com/vi/${id}/mqdefault.jpg`,
					text: clip(squash(s.description || '')),
				});
			}
			pageToken = pl.nextPageToken || '';
		} while (pageToken);
	}
}

// ---------- 4. extra search words ----------
const kwFile = join(root, 'src', 'data', 'search-keywords.json');
if (existsSync(kwFile)) {
	const extra = JSON.parse(await readFile(kwFile, 'utf8'));
	for (const [target, words] of Object.entries(extra)) {
		if (target.startsWith('_')) continue; // notes
		const hits = items.filter((i) => i.url === target || i.download === target || i.title === target || i.file === target);
		if (!hits.length) problems.push(`search-keywords.json: nothing matches "${target}"`);
		for (const h of hits) h.keywords = [h.keywords, words].filter(Boolean).join(' ');
	}
}

await mkdir(dirname(out), { recursive: true });
await writeFile(out, JSON.stringify({ items }));

console.log(
	`Search index: ${pages.length} pages, ${downloads.size} downloads, ${pdfCount} PDFs (${uploaded} copied to R2), ${videoCount} videos → public/_search/index.json`,
);
if (problems.length) console.log('\nNotes:\n  ' + problems.join('\n  '));
