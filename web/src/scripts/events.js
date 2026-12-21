// The events block on the home page: the next few events, as the same poster cards the /events page uses.
import { get } from './api.js';
import { el } from './format.js';
import { eventCard } from './event-card.js';

async function init(root) {
    const list = root.querySelector('.ev-grid');
    const limit = Number(root.dataset.limit) || 3;
    const note = text => list.replaceChildren(el('li', 'events-note', text));
    let shown;
    try {
        // the API only returns what we show: upcoming events first, and if there are none, any events
        shown = await get(`/events?active=true&limit=${limit}`);
        if (!shown.length) shown = await get(`/events?limit=${limit}`);
    }
    catch { return note('Could not load events. Please try again later.'); }
    if (!shown.length) return note('Events will be announced soon.');
    list.replaceChildren(...shown.map(eventCard));
}

document.querySelectorAll('.events').forEach(init);