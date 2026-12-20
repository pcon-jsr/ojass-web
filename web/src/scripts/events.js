// The events block on the home page: the next few events, as the same poster cards the /events page uses.
import { get } from './api.js';
import { el } from './format.js';
import { eventCard } from './event-card.js';

const DONE = ['COMPLETED', 'CANCELLED'];

async function init(root) {
    const list = root.querySelector('.ev-grid');
    const limit = Number(root.dataset.limit) || 3;
    const note = text => list.replaceChildren(el('li', 'events-note', text));
    let events;
    try { events = await get('/events?limit=100'); }
    catch { return note('Could not load events. Please try again later.'); }

    // upcoming first, then a few from the rest
    const live = events.filter(e => !DONE.includes(e.status));
    const shown = (live.length ? live : events).slice(0, limit);
    if (!shown.length) return note('Events will be announced soon.');
    list.replaceChildren(...shown.map(eventCard));
}

document.querySelectorAll('.events').forEach(init);