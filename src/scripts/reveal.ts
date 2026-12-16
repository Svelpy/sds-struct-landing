/**
 * Editorial reveals: blocks marked data-reveal rise into place the first time they enter the
 * screen, and data-draw elements (the process axis) draw themselves. Only when motion is
 * welcome: the <html> element carries the `motion` class from an inline script in the head,
 * and a CSS failsafe shows everything if this script never runs.
 */
const root = document.documentElement;

if (root.classList.contains('motion') && 'IntersectionObserver' in window) {
	const io = new IntersectionObserver(
		(entries) => {
			for (const entry of entries) {
				if (!entry.isIntersecting) continue;
				entry.target.classList.add('is-in');
				io.unobserve(entry.target);
			}
		},
		{ rootMargin: '0px 0px -8% 0px', threshold: 0.12 },
	);
	document.querySelectorAll('[data-reveal], [data-draw]').forEach((el) => io.observe(el));
}
root.classList.add('reveal-ready');
