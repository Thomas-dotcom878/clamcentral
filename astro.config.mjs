// @ts-check
import { defineConfig } from 'astro/config';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import tailwindcss from '@tailwindcss/vite';
import { keepTogether } from './src/lib/keep-together.mjs';

const SITE = 'https://www.clamcentral.com';

// After the site is built:
//  • keep "3-Steps", "Pre-K" and Bible references on one line on every page
//  • write sitemap.xml listing every page except those marked noindex (thank-you pages)
function keepTogetherIntegration() {
	return {
		name: 'keep-together-and-sitemap',
		hooks: {
			/** @param {{ dir: URL }} options */
			'astro:build:done': async ({ dir }) => {
				const root = fileURLToPath(dir);
				/** @type {string[]} */
				const urls = [];
				/** @param {string} folder */
				const walk = async (folder) => {
					for (const entry of await readdir(folder, { withFileTypes: true })) {
						const path = join(folder, entry.name);
						if (entry.isDirectory()) await walk(path);
						else if (entry.name.endsWith('.html')) {
							const html = await readFile(path, 'utf8');
							const out = keepTogether(html);
							if (out !== html) await writeFile(path, out);
							if (entry.name === 'index.html' && !/<meta name="robots" content="noindex"/.test(html)) {
								const rel = folder.slice(root.length).replace(/\\/g, '/').replace(/^\/|\/$/g, '');
								urls.push(SITE + '/' + (rel ? rel + '/' : ''));
							}
						}
					}
				};
				await walk(root);
				urls.sort();
				const xml =
					'<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
					urls.map((u) => `  <url><loc>${u}</loc></url>`).join('\n') +
					'\n</urlset>\n';
				await writeFile(join(root, 'sitemap.xml'), xml);
			},
		},
	};
}

// https://astro.build/config
export default defineConfig({
	site: SITE,
	integrations: [keepTogetherIntegration()],
	vite: {
		plugins: [tailwindcss()]
	}
});
