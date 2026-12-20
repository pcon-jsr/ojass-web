import { el, status, teamSize } from './format.js';

export function eventCard(e) {
    const li = el('li', 'ev-card');
    const a = el('a', 'ev-link');
    a.href = `/events/${encodeURIComponent(e.slug)}`;

    const poster = el('div', 'ev-poster');
    const img = el('img');
    Object.assign(img, { src: e.banner_url, alt: '', loading: 'lazy' });     // the name is right below
    poster.append(img);

    // anything other than "open" (closed, full, done ...) is called out on the poster
    const [label, tone] = status(e.status);
    const full = e.status === 'OPEN' && e.spots_left === 0;
    if (e.status !== 'OPEN' || full) {
        poster.append(el('span', `ed-tag ev-status ${tone === 'bad' ? 'ed-tag--bad' : 'ed-tag--warn'}`, full ? 'Full' : label));
    }

    const spots = e.status === 'OPEN' && e.spots_left > 0 ? ` · ${e.spots_left} spots left` : '';
    const foot = el('div', 'ev-foot');
    const more = el('span', 'ev-more', 'View details ');
    more.append(el('span', 'ev-arrow', '→'));
    foot.append(el('span', '', teamSize(e) + spots), more);

    a.append(poster, el('p', 'ev-eyebrow', e.category), el('h2', 'ev-title', e.name), el('p', 'ev-venue', e.venue || ' '), foot);
    li.append(a);
    return li;
}