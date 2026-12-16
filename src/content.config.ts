import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';
import { categoryIds } from './data/categories';

/**
 * Portfolio projects. Each project is one Markdown file in `src/content/projects/`,
 * with its images in `src/assets/projects/<slug>/`. The body is the short description.
 */
const projects = defineCollection({
	loader: glob({ pattern: '*.md', base: './src/content/projects' }),
	schema: ({ image }) =>
		z.object({
			title: z.string(),
			client: z.string(),
			city: z.string().optional(),
			country: z.enum(['Bolivia', 'México', 'Argentina', 'Paraguay']),
			year: z.number().int(),
			keywords: z.array(z.string()).min(1),
			categories: z.array(z.enum(categoryIds)).min(1),
			featured: z.boolean().default(false),
			order: z.number(),
			brochurePage: z.number().int(),
			cover: image(),
			coverAlt: z.string(),
			gallery: z.array(z.object({ src: image(), alt: z.string() })).default([]),
		}),
});

export const collections = { projects };
