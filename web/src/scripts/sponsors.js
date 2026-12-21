// Sponsor logos in an endless slide. The list is rendered twice and the track
// slides by exactly one copy, so the loop has no jump.
import { get } from './api.js';
import { el } from './format.js';

const SPEED = 60;   // px per second

function sponsor(s, hidden) {
    const link = s.website_url ? el('a', 'sponsor') : el('div', 'sponsor');
    link.dataset.tier = s.tier;
    if (s.website_url) {
        link.href = s.website_url;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        if (hidden) link.tabIndex = -1;
    }
    if (s.logo_url) {
        const img = el('img');
        img.src = s.logo_url;
        img.alt = hidden ? '' : s.name;
        img.loading = 'lazy';
        link.append(img);
    }
    else link.append(el('span', '', s.name));
    return link;
}

function group(list, hidden) {
    const g = el('div', 'sponsors-group');
    if (hidden) g.setAttribute('aria-hidden', 'true');
    g.append(...list.map(s => sponsor(s, hidden)));
    return g;
}

async function init(root) {
    let list;
    try { list = await get('/sponsors'); }
    catch { return; }                       // no sponsors, no section
    if (!list.length) return;

    const track = root.querySelector('.sponsors-track');
    const first = group(list, false);
    track.append(first, group(list, true));
    root.hidden = false;

    requestAnimationFrame(() => {
        const seconds = Math.max(15, first.getBoundingClientRect().width / SPEED);
        track.style.setProperty('--sponsors-time', `${Math.round(seconds)}s`);
    });
}

document.querySelectorAll('.sponsors').forEach(init);
