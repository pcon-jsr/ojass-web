// Fills every .events section (home page and /events) with event cards.
import { get } from './api.js';
import { chips, el, teamSize } from './format.js';

const DONE = ['COMPLETED', 'CANCELLED'];

function card(e) {
    const li = el('li');
    const a = el('a', 'event-card');
    a.href = `/events/${encodeURIComponent(e.slug)}`;

    const banner = el('img', 'event-card-banner');
    Object.assign(banner, { src: e.banner_url, alt: '', loading: 'lazy' });   // the name is right below

    const spots = e.spots_left == null ? '' : e.spots_left === 0 ? ' · Full' : ` · ${e.spots_left} spots left`;
    a.append(banner, chips(e), el('h3', '', e.name), el('div', 'meta', e.venue), el('div', 'foot', teamSize(e) + spots));
    li.append(a);
    return li;
}

function show(list, events, note) {
    list.replaceChildren(...(events.length ? events.map(card) : [el('li', 'events-note', note)]));
}

async function init(root) {
    const list = root.querySelector('.events-list');
    const limit = Number(root.dataset.limit) || 0;
    let events;
    try {
        events = await get('/events?limit=100');
    }
    catch {
        return show(list, [], 'Could not load events. Please try again later.');
    }

    if (limit) {   // home page: upcoming first, then a few from the rest
        const live = events.filter(e => !DONE.includes(e.status));
        return show(list, (live.length ? live : events).slice(0, limit), 'Events will be announced soon.');
    }

    let category = 'ALL';
    const draw = () => show(list, events.filter(e => category === 'ALL' || e.category === category), 'No events in this category yet.');

    const filters = root.querySelector('.events-filters');
    if (filters) {
        // only categories that have events, including ones typed in by the superadmin
        const categories = [...new Set(events.map(e => e.category))].sort((a, b) => a.localeCompare(b));
        for (const c of ['ALL', ...categories]) {
            const b = el('button', '', c === 'ALL' ? 'All' : c);
            b.type = 'button';
            b.setAttribute('aria-pressed', c === category);
            b.addEventListener('click', () => {
                category = c;
                filters.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b));
                draw();
            });
            filters.append(b);
        }
    }
    draw();
}

document.querySelectorAll('.events').forEach(init);
