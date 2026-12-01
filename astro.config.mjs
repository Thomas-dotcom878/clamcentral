// @ts-check
import { defineConfig } from 'astro/config';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import tailwindcss from '@tailwindcss/vite';
import { keepTogether } from './src/lib/keep-together.mjs';

// After the site is built: keep "3-Steps", "Pre-K" and Bible references on one line on every page.
function keepTogetherIntegration() {
	return {
		name: 'keep-together',
		hooks: {
			/** @param {{ dir: URL }} options */
			'astro:build:done': async ({ dir }) => {
				/** @param {string} folder */
				const walk = async (folder) => {
					for (const entry of await readdir(folder, { withFileTypes: true })) {
						const path = join(folder, entry.name);
						if (entry.isDirectory()) await walk(path);
						else if (entry.name.endsWith('.html')) {
							const html = await readFile(path, 'utf8');
							const out = keepTogether(html);
							if (out !== html) await writeFile(path, out);
						}
					}
				};
				await walk(fileURLToPath(dir));
			},
		},
	};
}

// https://astro.build/config
export default defineConfig({
	integrations: [keepTogetherIntegration()],
	vite: {
		plugins: [tailwindcss()]
	}
});
