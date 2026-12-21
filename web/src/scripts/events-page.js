// The /events page: GET /api/events, shown as posters, filtered by category and by individual / team events.
import { get } from './api.js';
import { el } from './format.js';
import { eventCard } from './event-card.js';
import { toast } from './ui/toast.js';

const grid = document.getElementById('ev-grid');
const tabs = document.getElementById('ev-tabs');
const types = document.getElementById('ev-type');

function note(text) {
    grid.replaceChildren(el('li', 'ed-empty ev-empty', text));
    grid.setAttribute('aria-busy', 'false');
}

// a row of buttons where exactly one is pressed; calls onPick(value) when it changes
function choices(box, items, onPick, className) {
    for (const [value, label] of items) {
        const b = el('button', className, label);
        b.type = 'button';
        b.setAttribute('aria-pressed', String(value === items[0][0]));
        b.addEventListener('click', () => {
            box.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
            onPick(value);
        });
        box.append(b);
    }
}

async function init() {
    let events;
    try { events = await get('/events?limit=100'); }
    catch {
        toast.error('Could not load events. Please try again later.');
        return note('Could not load events.');
    }
    if (!events.length) return note('Events will be announced soon.');

    let category = 'ALL';
    let type = 'ALL';        // ALL, SOLO or TEAM
    const draw = () => {
        const shown = events.filter(e =>
            (category === 'ALL' || e.category === category) &&
            (type === 'ALL' || (type === 'TEAM') === e.is_team_event));
        if (!shown.length) return note('No events match these filters.');
        grid.replaceChildren(...shown.map(eventCard));
        grid.setAttribute('aria-busy', 'false');
    };

    // only categories that have events, including ones typed in by the superadmin
    const categories = [...new Set(events.map(e => e.category))].sort((a, b) => a.localeCompare(b));
    choices(tabs, [['ALL', 'All'], ...categories.map(c => [c, c.charAt(0) + c.slice(1).toLowerCase()])],
        c => { category = c; draw(); }, 'ev-tab');
    choices(types, [['ALL', 'All'], ['SOLO', 'Individual'], ['TEAM', 'Team']],
        t => { type = t; draw(); }, '');
    draw();
}

init();