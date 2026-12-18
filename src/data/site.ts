import type { CategoryId } from './categories';

export const site = {
	name: 'SDS Structures Design & Solutions',
	shortName: 'SDS',
	url: 'https://www.sdstruct.com',
	title: 'SDS Structures Design & Solutions | Cálculo estructural en Santa Cruz, Bolivia',
	description:
		'Cálculo y diseño de estructuras metálicas, de hormigón armado y de perfiles conformados en frío. Más de 80 proyectos para clientes de Bolivia, México, Argentina y Paraguay.',
	/** A lower bound: the page always says "más de" (or "+") before it */
	projectsDelivered: 80,
	countries: ['Bolivia', 'México', 'Argentina', 'Paraguay'],
};

const whatsappNumber = '59178015670';

export const contact = {
	phoneDisplay: '+591 780 15 670',
	phoneE164: '+59178015670',
	email: 'mario.duran@sdstruct.com',
	street: 'Urbanización Akualand Guapay, Calle 12 #11',
	city: 'Santa Cruz de la Sierra',
	country: 'Bolivia',
	mapsUrl:
		'https://www.google.com/maps/search/?api=1&query=' +
		encodeURIComponent('Urbanización Akualand Guapay, Calle 12, Santa Cruz de la Sierra, Bolivia'),
};

/** wa.me link, optionally with a prefilled message. */
/** Street for display: keeps the house number with its street on narrow screens */
export const streetDisplay = contact.street.replace(/ (\S+) (#\S+)$/, '\u00a0$1\u00a0$2');

export function whatsappLink(text?: string) {
	const base = `https://wa.me/${whatsappNumber}`;
	return text ? `${base}?text=${encodeURIComponent(text)}` : base;
}

export const quoteMessage = 'Hola, quisiera cotizar un proyecto estructural.';

/** The Nosotros section, word for word from the brochure's "Acerca de nosotros" page. */
export const about = {
	title: 'Acerca de nosotros',
	lead: 'Nos especializamos en el desarrollo de soluciones estructurales, independientemente de su escala o nivel de complejidad.',
	paragraphs: [
		{
			icon: 'planos',
			text: 'En SDS promovemos la excelencia en cada etapa del proceso, desde la concepción inicial hasta la entrega de documentación técnica, asegurando planos y reportes claros, precisos y alineados con los más altos estándares de calidad.',
		},
		{
			icon: 'experiencia',
			text: 'Contamos con la experiencia, el conocimiento y la capacidad técnica necesarios para abordar cada proyecto con responsabilidad, eficiencia y criterio profesional.',
		},
		{
			icon: 'seguridad',
			text: 'Nuestro compromiso es brindar a nuestros clientes soluciones estructurales seguras y eficientes, garantizando resultados confiables, duraderos y sostenibles en el tiempo.',
		},
	] as const,
};

export type ServiceIcon = 'portico' | 'hormigon' | 'omega' | 'consultoria' | 'vibracion';

export const services: {
	title: string;
	text: string;
	category: CategoryId;
	icon: ServiceIcon;
}[] = [
	{
		title: 'Estructuras metálicas',
		text: 'Galpones, cubiertas de grandes luces, entrepisos y estructuras temporales para eventos, con perfiles laminados, armados y de sección variable.',
		category: 'metalica',
		icon: 'portico',
	},
	{
		title: 'Hormigón armado',
		text: 'Viviendas y edificaciones con sus fundaciones, losas y cubiertas, con secciones optimizadas y planos de detalle completos.',
		category: 'hormigon',
		icon: 'hormigon',
	},
	{
		title: 'Perfiles conformados en frío y steel framing',
		text: 'Viguetas de alma abierta (joist), paneles y entrepisos de steel framing, con verificación de cada perfil ante esfuerzos combinados.',
		category: 'conformados',
		icon: 'omega',
	},
	{
		title: 'Consultoría y verificación',
		text: 'Revisión de diseños, verificación de perfiles y readecuación de estructuras existentes para constructoras y fabricantes, también a distancia.',
		category: 'consultoria',
		icon: 'consultoria',
	},
	{
		title: 'Análisis especiales',
		text: 'Vibraciones en entrepisos y en estructuras con público, cargas de viento sobre cubiertas de grandes luces y conexiones modeladas con elementos finitos.',
		category: 'analisis',
		icon: 'vibracion',
	},
];

export const clientsByCountry: { country: string; clients: { name: string; city?: string }[] }[] = [
	{
		country: 'Bolivia',
		clients: [
			{ name: 'EDIFICRUZ SRL', city: 'Santa Cruz de la Sierra' },
			{ name: 'MECPETROL S.R.L.', city: 'Santa Cruz de la Sierra' },
			{ name: 'Salmet S.R.L.' },
			{ name: 'TERRA Eventos', city: 'Oruro' },
		],
	},
	{ country: 'México', clients: [{ name: 'Acero Tecnologías SA', city: 'Nuevo León' }] },
	{ country: 'Argentina', clients: [{ name: 'BATZA Ingeniería en Steel Framing', city: 'Córdoba' }] },
	{ country: 'Paraguay', clients: [{ name: 'DELTA Ingeniería S.R.L.', city: 'Asunción' }] },
];

export const nav = [
	{ href: '#servicios', label: 'Servicios' },
	{ href: '#proyectos', label: 'Proyectos' },
	{ href: '#nosotros', label: 'Nosotros' },
	{ href: '#contacto', label: 'Contacto' },
];
