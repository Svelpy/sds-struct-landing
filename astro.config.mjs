// @ts-check
import { defineConfig } from 'astro/config';

import tailwindcss from '@tailwindcss/vite';

// https://astro.build/config
export default defineConfig({
	site: 'https://www.sdstruct.com',
	vite: {
		plugins: [tailwindcss()],
		build: {
			// three.js is one lazy chunk (~140 kB gzipped), loaded only by the 3D chapters
			chunkSizeWarningLimit: 600,
		},
	},
});
