# SDS · Structures Design & Solutions

Landing de SDS, firma de cálculo y diseño estructural de Santa Cruz de la Sierra, Bolivia. Hecha con Astro 7, Tailwind CSS 4 y Three.js (los tres capítulos 3D que avanzan con el scroll). La tipografía es IBM Plex Sans.

## Requisitos

- Node.js 22.23.4 o superior (lo exige Astro 7.5).

## Comandos

| Comando | Qué hace |
| :-- | :-- |
| `npm install` | Instala las dependencias |
| `npx astro dev --background` | Levanta el servidor de desarrollo en segundo plano en `http://localhost:4321` (`astro dev status`, `astro dev logs`, `astro dev stop`) |
| `npm run check` | Revisa tipos y plantillas con `astro check` |
| `npm run build` | Genera el sitio estático en `./dist/` |
| `npm run preview` | Sirve `./dist/` para revisarlo antes de publicar |

## Dónde está cada cosa

```text
src/
├── content/projects/     Un archivo .md por proyecto del portafolio
├── assets/projects/      Imágenes de cada proyecto, en una carpeta por slug
├── assets/brand/         Logo de SDS (extraído del brochure)
├── data/site.ts          Contacto, servicios, proceso, clientes y menú
├── data/categories.ts    Categorías de los filtros de proyectos
├── data/clientMap.ts     Mapa de clientes: ciudades, etiquetas y puntos (se calcula al compilar)
├── components/           Secciones de la página
├── scripts/hero/         Capítulo 3D del inicio: el galpón (geometría, solver, escena)
├── scripts/joint/        Capítulo "Uniones": la unión viga-columna (piezas, escena)
├── scripts/finale/       Capítulo "Nuestra firma": el logo como edificio
├── scripts/scrolly.ts    Capítulos fijados al scroll y bucle de animación compartidos
├── scripts/framing.ts    Rectángulos de pantalla y órbitas de cámara (sin Three.js)
├── scripts/framer.ts     Encuadre de la cámara dentro de un rectángulo de pantalla
├── scripts/reveal.ts     Aparición de bloques al entrar en pantalla
├── scripts/loadpath.ts   Fondo animado de las secciones claras: la ruta de la carga
├── styles/global.css     Colores, tipografía y piezas comunes (cajetín, botones)
└── layouts/Layout.astro  SEO, Open Graph y datos estructurados (JSON-LD)
```

## Cambiar datos de contacto

Todo sale de `src/data/site.ts`: teléfono, WhatsApp, correo, dirección, países y el total de proyectos (`projectsDelivered`). Un cambio ahí se refleja en el encabezado, el formulario, el pie, los enlaces de WhatsApp y el JSON-LD.

## Agregar un proyecto

1. Cree la carpeta `src/assets/projects/<slug>/` con la imagen principal (`cover.png` o `.jpg`) y, si tiene, las de la galería.
2. Cree `src/content/projects/<slug>.md`:

```md
---
title: Galpón industrial de 40 × 20 m
client: Nombre del cliente
city: Santa Cruz de la Sierra        # opcional
country: Bolivia                     # Bolivia, México, Argentina o Paraguay
year: 2026
keywords: [estructura metálica, galpón]
categories: [metalica]               # metalica, conformados, hormigon, consultoria, analisis
order: 9                             # posición en la lista
featured: false                      # true = lámina a todo el ancho
brochurePage: 82
cover: ../../assets/projects/<slug>/cover.png
coverAlt: Qué muestra la imagen principal.
gallery:
  - src: ../../assets/projects/<slug>/detalle.png
    alt: Qué muestra esta imagen.
---

Descripción breve del proyecto, en una o dos oraciones.
```

Los filtros, sus conteos y los enlaces "Ver N proyectos" de Servicios se actualizan solos. Si el país es nuevo, agréguelo al `enum` de `src/content.config.ts` y a `site.countries`.

Las imágenes se optimizan al compilar (WebP en varios anchos), así que conviene subirlas en buena resolución.

## Capítulos 3D

Tres secciones quedan fijas en pantalla mientras se hace scroll, y el scroll hace avanzar la animación. En el inicio y en Uniones, las pestañas saltan a cada etapa.

1. **Inicio** (`Hero.astro`): el galpón de 67,5 × 30 m de DELTA Ingeniería en cinco etapas: estructuración, cargas, análisis, verificación y planos. La deformada y los colores de demanda/capacidad salen de un cálculo real de rigidez de un pórtico plano (`src/scripts/hero/frame-solver.ts`). Al final, el modelo se aplana en la elevación acotada del pórtico tipo.
2. **Uniones** (`Joint.astro`): una unión viga-columna con placa de extremo. Sus piezas se dibujan por separado, se ensamblan con los pernos, se dividen en elementos finitos y se colorean con un mapa de esfuerzos ilustrativo. El enlace "Ver un caso real" abre la ficha del Estadio Tahuichi.
3. **Nuestra firma** (`Finale.astro`): el logo de SDS reconstruido como un edificio de nueve niveles. Se dibuja piso por piso y gira hasta la única vista en la que coincide con el logo. La geometría está medida sobre `src/assets/brand/sds-mark.png` (`src/scripts/finale/mark.ts`).

Los resultados de cálculo que se muestran son ilustrativos.

- Three.js (unos 140 kB comprimido) se carga aparte, solo cuando un capítulo está por aparecer. Cada animación se pausa fuera de pantalla.
- Con "reducir movimiento" activado en el sistema, los capítulos no se fijan al scroll. Cada uno muestra una etapa fija: los planos del galpón, el mapa de esfuerzos de la unión y el logo como edificio. Las pestañas cambian de etapa sin animación.
- Sin WebGL o sin JavaScript, cada capítulo muestra su versión estática: el render del galpón, el mapa de esfuerzos real de la cubierta del Estadio Tahuichi y el logo.

## Fondo: la ruta de la carga

Las secciones claras comparten una sola lámina de fondo (`LoadPath.astro` y `src/scripts/loadpath.ts`). La página se dibuja como el corte de un edificio: cada sección clara (las que llevan `data-floor`) es un piso con su viga, dos columnas bajan por los márgenes y al pie de la página hay una zapata. Una carga P avanza con el scroll: cruza cada viga, baja por la columna al piso siguiente y termina en la zapata.

- Mientras la carga cruza una viga, se dibujan la deformada y el diagrama de momentos, con su valor (M = P·a·b/L, exacto para una viga simplemente apoyada).
- La deformada es el primer modo de vibración de la viga: con un scroll rápido, la viga sigue vibrando un momento después de que pasa la carga.
- Para sumar un piso, basta con poner `data-floor` en una sección clara sin fondo propio. Las secciones oscuras tapan el dibujo.
- Con "reducir movimiento" se ve el edificio quieto con la ruta completa, sin la carga. Sin JavaScript queda solo la retícula del papel.

## Despliegue (Cloudflare Workers)

El sitio se publica como archivos estáticos en un Worker (`wrangler.jsonc`). Los headers de caché están en `public/_headers`.

- `npm run preview:cf` compila y lo sirve en local con el runtime de Cloudflare.
- `npx wrangler login` inicia sesión en Cloudflare (solo la primera vez).
- `npm run deploy` compila y publica.
