// The sponsors page: GET /api/sponsors (the same list the home page slider uses), grouped by tier.
// The API already sorts by tier and display order; we only have to cut it into blocks.
// "Partner with us": there is no inquiry endpoint, so the form opens the visitor's email app, addressed to the team.
import { get } from './api.js';
import { $, el } from './format.js';
import { toast } from './ui/toast.js';

// same names as the backend's SponsorTier, in the order they are shown
const TIERS = [
    ['TITLE', 'Title Sponsor'],
    ['PLATINUM', 'Platinum Sponsors'],
    ['GOLD', 'Gold Sponsors'],
    ['SILVER', 'Silver Sponsors'],
    ['PARTNER', 'Partners'],
];
const INBOX = 'corporate.ojass@nitjsr.ac.in';

function box(s) {
    const node = s.website_url ? el('a', 'sp-box') : el('div', 'sp-box');
    if (s.website_url) {
        node.href = s.website_url;
        node.target = '_blank';
        node.rel = 'noopener noreferrer';
        node.setAttribute('aria-label', `${s.name} (opens their website)`);
    }
    if (s.logo_url) {
        const img = el('img');
        img.src = s.logo_url;
        img.alt = s.website_url ? '' : s.name;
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
    catch {
        status.textContent = 'Could not load the sponsors. Please try again later.';
        toast.error('Could not load the sponsors.');
        return;
    }
    if (!list.length) { status.textContent = 'Our sponsors will be announced soon.'; return; }

    const blocks = [];
    for (const [tier, label] of TIERS) {
        const group = list.filter(s => s.tier === tier);
        if (!group.length) continue;
        const section = el('section', 'sp-tier');
        section.dataset.tier = tier;
        const row = el('div', 'sp-row');
        row.append(...group.map(box));
        section.append(el('h2', '', label), row);
        blocks.push(section);
    }
    $('tiers-list').replaceChildren(...blocks);
    status.hidden = true;
}

function drawer() {
    const dialog = $('partner-drawer');
    const form = $('partner-form');
    $('partner-open').addEventListener('click', () => dialog.showModal());
    $('partner-close').addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close(); });   // the dimmed area

    form.addEventListener('submit', e => {
        e.preventDefault();
        const d = Object.fromEntries(new FormData(form));
        const body = [`Organization: ${d.org}`, `Email: ${d.email}`, `Tier: ${d.tier}`, '', d.notes || ''].join('\n');
        const href = `mailto:${INBOX}?subject=${encodeURIComponent(`Sponsorship inquiry: ${d.org}`)}&body=${encodeURIComponent(body)}`;
        dialog.close();
        form.reset();
        toast.info(`Opening your email app. If nothing opens, write to ${INBOX}.`, { title: 'Almost there', duration: 7000 });
        location.href = href;
    });
}

init();
drawer();
