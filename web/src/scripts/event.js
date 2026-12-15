// The page behind /events/<slug>: Caddy serves this one page for every event
// and the slug is read from the URL.
import { get } from './api.js';
import { registerBox } from './event-register.js';
import { el, rupees, status, teamSize } from './format.js';

const root = document.getElementById('event');
const slug = decodeURIComponent(location.pathname.split('/').filter(Boolean)[1] || '');

function fact(dl, label, value) {
    const box = el('div');
    box.append(el('dt', '', label), el('dd', '', value));
    dl.append(box);
}

function link(text, href, className = 'btn ghost') {
    const a = el('a', className, text);
    a.href = href;
    return a;
}

function render(e) {
    document.title = `${e.name} | OJASS '27`;
    const back = link('← All events', '/events', 'event-back');

    const banner = el('img', 'event-banner');
    Object.assign(banner, { src: e.banner_url, alt: `${e.name} banner` });

    // always six cells (3 x 2), prize pool last
    const facts = el('dl', 'event-facts');
    fact(facts, 'Category', e.category);
    fact(facts, 'Status', status(e.status)[0]);
    fact(facts, 'Venue', e.venue || 'To be announced');
    fact(facts, 'Format', teamSize(e));
    fact(facts, 'Coordinator', e.coordinator_name || 'To be announced');
    fact(facts, 'Prize pool', e.prize_pool == null ? 'To be announced' : rupees(e.prize_pool * 100));

    const parts = [back, banner, el('h1', '', e.name), facts];

    // one rulebook button: the event's link, or else the uploaded PDF
    const rulebook = e.rulebook_url || e.materials.find(m => m.kind === 'RULEBOOK')?.url;
    if (rulebook) {
        const box = el('div', 'event-rulebook');
        box.append(link('Rulebook', rulebook));
        parts.push(box);
    }

    if (e.description) parts.push(el('h2', '', 'About'), el('p', 'event-description', e.description));

    const files = e.materials.filter(m => m.kind !== 'RULEBOOK').map(m => link(m.title || m.original_name, m.url));
    if (files.length) {
        const box = el('div', 'event-links');
        box.append(...files);
        parts.push(el('h2', '', 'Downloads'), box);
    }

    root.replaceChildren(...parts);

    // these load after the page is shown
    registerBox(e).then(box => root.append(box));
    if (e.results_published) results(e.slug).then(block => block && root.append(...block));
}

// GET /events/{slug}/results (public, once published)
async function results(slug) {
    let rows;
    try { rows = await get(`/events/${encodeURIComponent(slug)}/results`); }
    catch { return null; }
    const table = el('table', 'event-prizes');
    const head = el('tr');
    ['Position', 'Winner'].forEach(h => head.append(el('th', '', h)));
    table.append(head);
    for (const r of rows) {
        const who = r.members.length ? `${r.name} (${r.members.join(', ')})` : r.name;
        const tr = el('tr');
        [r.position, who].forEach(v => tr.append(el('td', '', String(v))));
        table.append(tr);
    }
    return [el('h2', '', 'Results'), table];
}

async function load() {
    if (!slug) return root.replaceChildren(el('p', 'event-note', 'Event not found.'), link('← All events', '/events', 'event-back'));
    try {
        render(await get(`/events/${encodeURIComponent(slug)}`));
    }
    catch (err) {
        const msg = err.status === 404 ? 'Event not found.' : 'Could not load this event. Please try again later.';
        root.replaceChildren(el('p', 'event-note', msg), link('← All events', '/events', 'event-back'));
    }
}

load();
