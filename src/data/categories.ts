/** Project categories, shared by the content schema, the filters and the services list. */
export const categories = [
	{ id: 'metalica', label: 'Estructura metálica' },
	{ id: 'conformados', label: 'Conformados en frío' },
	{ id: 'hormigon', label: 'Hormigón armado' },
	{ id: 'consultoria', label: 'Consultoría' },
	{ id: 'analisis', label: 'Análisis especiales' },
] as const;

export type CategoryId = (typeof categories)[number]['id'];

export const categoryIds = categories.map((c) => c.id) as [CategoryId, ...CategoryId[]];
