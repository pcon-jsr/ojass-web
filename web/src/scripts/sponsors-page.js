// The sponsors page: GET /api/sponsors (the same list the home page slider uses), grouped by tier.
// The API already sorts by tier and display order; we only have to cut it into blocks.
import { get } from './api.js';
import { $, el } from './format.js';

// same names as the backend's SponsorTier, in the order they are shown
const TIERS = [
    ['TITLE', 'Title sponsor'],
    ['PLATINUM', 'Platinum sponsors'],
    ['GOLD', 'Gold sponsors'],
    ['SILVER', 'Silver sponsors'],
    ['PARTNER', 'Partners'],
];

function logo(s) {
    const node = s.website_url ? el('a', 'sponsor-logo') : el('div', 'sponsor-logo');
    if (s.website_url) {
        node.href = s.website_url;
        node.target = '_blank';
        node.rel = 'noopener noreferrer';
    }
    if (s.logo_url) {
        const img = el('img');
        img.src = s.logo_url;
        img.alt = s.name;
        img.loading = 'lazy';
        node.append(img);
    }
    else node.append(el('span', '', s.name));
    return node;
}

async function init() {
    const status = $('tiers-status');
    let list;
    try { list = await get('/sponsors'); }
    catch { status.textContent = 'Could not load the sponsors. Please try again later.'; return; }
    if (!list.length) { status.textContent = 'Our sponsors will be announced soon.'; return; }

    const blocks = [];
    for (const [tier, label] of TIERS) {
        const group = list.filter(s => s.tier === tier);
        if (!group.length) continue;
        const section = el('section', 'tier');
        section.dataset.tier = tier;
        const row = el('div', 'tier-logos');
        row.append(...group.map(logo));
        section.append(el('h2', '', label), row);
        blocks.push(section);
    }
    $('tiers-list').replaceChildren(...blocks);
    status.hidden = true;
}

init();
