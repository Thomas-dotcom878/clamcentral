// Keeps certain terms on one line so they never split at the end of a line:
//   • hyphenated names such as "3-Steps" and "Pre-K"
//   • Bible references such as "Daniel 1:1-21", "Matthew 28:19,20" or "1 Corinthians 13"
// It runs on the finished HTML of every page when the site is built (see astro.config.mjs),
// so new pages are covered automatically.

// Add more hyphenated terms here if needed.
const TERMS = ['3-Steps', '3-steps', '3-STEPS', 'Pre-K', 'Pre-k', 'PRE-K'];

const BOOKS = [
	'Genesis', 'Exodus', 'Leviticus', 'Numbers', 'Deuteronomy', 'Joshua', 'Judges', 'Ruth',
	'1 Samuel', '2 Samuel', '1 Kings', '2 Kings', '1 Chronicles', '2 Chronicles', 'Ezra', 'Nehemiah',
	'Esther', 'Job', 'Psalms', 'Psalm', 'Proverbs', 'Ecclesiastes', 'Song of Solomon', 'Song of Songs',
	'Isaiah', 'Jeremiah', 'Lamentations', 'Ezekiel', 'Daniel', 'Hosea', 'Joel', 'Amos', 'Obadiah',
	'Jonah', 'Micah', 'Nahum', 'Habakkuk', 'Zephaniah', 'Haggai', 'Zechariah', 'Malachi',
	'Matthew', 'Mark', 'Luke', 'John', 'Acts', 'Romans', '1 Corinthians', '2 Corinthians', 'Galatians',
	'Ephesians', 'Philippians', 'Colossians', '1 Thessalonians', '2 Thessalonians', '1 Timothy',
	'2 Timothy', 'Titus', 'Philemon', 'Hebrews', 'James', '1 Peter', '2 Peter', '1 John', '2 John',
	'3 John', 'Jude', 'Revelation',
];

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const book = BOOKS.sort((a, b) => b.length - a.length).map((b) => esc(b).replace(/ /g, '\\s')).join('|');
// Book, chapter, optional :verse, optional ranges/lists: "Daniel 1", "Daniel 1:1-21", "Matthew 28:19,20", "Daniel 5:1-6:28"
const num = '\\d{1,3}(?::\\d{1,3})?';
const REF = `(?:${book})\\s\\d{1,3}(?::\\d{1,3})?(?:\\s?[-–]\\s?${num}|,\\s?${num})*`;
const TERM = TERMS.map(esc).join('|');
const PATTERN = new RegExp(`(?<![\\w-])(?:${REF}|${TERM})(?![\\w-])`, 'g');

const SKIP = new Set(['script', 'style', 'title', 'textarea', 'head', 'svg']);

export function keepTogether(html) {
	const parts = html.split(/(<[^>]*>)/);
	const stack = [];
	for (let i = 0; i < parts.length; i++) {
		const part = parts[i];
		if (!part) continue;
		if (part[0] === '<') {
			const m = part.match(/^<\/?\s*([a-zA-Z0-9-]+)/);
			if (!m) continue;
			const tag = m[1].toLowerCase();
			if (!SKIP.has(tag)) continue;
			if (part[1] === '/') {
				const at = stack.lastIndexOf(tag);
				if (at >= 0) stack.length = at;
			} else if (!part.endsWith('/>')) stack.push(tag);
			continue;
		}
		if (stack.length) continue;
		parts[i] = part.replace(PATTERN, (t) => `<span style="white-space:nowrap">${t}</span>`);
	}
	return parts.join('');
}
