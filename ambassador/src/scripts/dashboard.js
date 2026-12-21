// The ambassador dashboard: totals, the share link, and the list of referred people.
// Everything comes from the OJASS API (/ambassador/me and /ambassador/referrals).
import { get } from './api.js';
import { requireSession } from './session.js';
import { initTabs } from './tabs.js';
import { $, clock, day, el, mainSite, rupees } from './format.js';

const PAGE = 25;
const REFRESH_MS = 60_000;

const state = { me: null, status: 'all', q: '', items: [], total: 0, version: 0 };

function only(id) {
    for (const s of ['state-loading', 'state-blocked', 'state-error', 'dash']) $(s).hidden = s !== id;
}

// ---------- totals and share card ----------
function renderMe(me) {
    $('hello').textContent = `Hello, ${me.name.split(' ')[0]}`;
    $('stat-total').textContent = me.stats.total;
    $('stat-paid').textContent = me.stats.paid;
    $('stat-unpaid').textContent = me.stats.unpaid;
    $('refs-badge').textContent = me.stats.total || '';
    $('stat-earn').textContent = rupees(me.stats.earnings_paise);
    $('stat-earn-note').textContent = `${rupees(me.rate_paise)} for each paid referral`;
    $('code').textContent = me.referral_code;
    $('share-link').textContent = me.share_url;
    const text = `Join OJASS '27, the techno-management fest of NIT Jamshedpur! Sign up with my code ${me.referral_code}: ${me.share_url}`;
    $('whatsapp').href = `https://wa.me/?text=${encodeURIComponent(text)}`;
}

async function copy(text, button) {
    const label = button.textContent;
    try {
        await navigator.clipboard.writeText(text);
        button.textContent = 'Copied!';
    }
    catch {
        // clipboard needs a secure page; fall back to selecting the text for the user
        const range = document.createRange();
        range.selectNodeContents($(button.id === 'copy-code' ? 'code' : 'share-link'));
        getSelection().removeAllRanges();
        getSelection().addRange(range);
        button.textContent = 'Press Ctrl+C';
    }
    setTimeout(() => { button.textContent = label; }, 1800);
}

$('copy-link').addEventListener('click', e => copy(state.me.share_url, e.currentTarget));
$('copy-code').addEventListener('click', e => copy(state.me.referral_code, e.currentTarget));

// ---------- referrals ----------
function setStatus(text, bad = false) {
    const node = $('list-status');
    node.textContent = text;
    node.className = bad ? 'bad' : '';
}

function renderList() {
    const rows = $('rows');
    rows.replaceChildren(...state.items.map(r => {
        const tr = el('tr');
        tr.append(el('td', 'name', r.name), el('td', '', r.college), el('td', 'when', day(r.joined_at)));
        const pay = el('td');
        pay.append(el('span', r.paid ? 'ed-tag' : 'ed-tag ed-tag--warn', r.paid ? 'Paid' : 'Not paid'));
        tr.append(pay, el('td', 'when', day(r.paid_at)));
        return tr;
    }));

    const filtered = state.q || state.status !== 'all';
    const empty = $('empty');
    empty.hidden = state.items.length > 0;
    empty.textContent = filtered
        ? 'No referrals match your search.'
        : 'No one has signed up with your code yet. Share your link to get started.';
    $('rows').closest('table').hidden = state.items.length === 0;

    $('more').hidden = state.items.length >= state.total;
    setStatus(state.total ? `Showing ${state.items.length} of ${state.total}` : '');
    $('updated').textContent = `Updated ${clock(new Date())}`;
}

async function loadReferrals({ append = false } = {}) {
    const version = ++state.version;
    if (!append) setStatus('Loading…');
    try {
        const params = new URLSearchParams({ status: state.status, limit: PAGE, offset: append ? state.items.length : 0 });
        if (state.q) params.set('q', state.q);
        const page = await get(`/ambassador/referrals?${params}`);
        if (version !== state.version) return;   // a newer request replaced this one
        state.items = append ? state.items.concat(page.items) : page.items;
        state.total = page.total;
        renderList();
    }
    catch (e) {
        if (version === state.version) setStatus(e.message, true);
    }
}

for (const b of document.querySelectorAll('.seg button')) {
    b.addEventListener('click', () => {
        state.status = b.dataset.status;
        for (const x of document.querySelectorAll('.seg button')) x.setAttribute('aria-pressed', String(x === b));
        loadReferrals();
    });
}

let timer;
$('search').addEventListener('input', e => {
    clearTimeout(timer);
    timer = setTimeout(() => {
        state.q = e.target.value.trim();
        loadReferrals();
    }, 300);
});

$('more').addEventListener('click', () => loadReferrals({ append: true }));

// ---------- tabs: Share / Your referrals (kept in the address as #referrals) ----------
const TABS = ['share', 'referrals'];
const tabs = initTabs($('dash-tabs'), TABS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'share', (key, { user }) => {
    for (const t of TABS) $(`panel-${t}`).hidden = t !== key;
    if (user) history.replaceState(null, '', key === 'share' ? location.pathname + location.search : `#${key}`);
});
addEventListener('hashchange', () => { if (TABS.includes(location.hash.slice(1))) tabs.activate(location.hash.slice(1)); });

// ---------- loading and keeping up to date ----------
async function load() {
    only('state-loading');
    try {
        state.me = await get('/ambassador/me');
    }
    catch (e) {
        if (e.status === 403) {
            $('blocked-text').textContent = e.message;
            $('main-site').href = mainSite('/');
            only('state-blocked');
        }
        else {
            $('error-text').textContent = e.message;
            only('state-error');
        }
        return;
    }
    renderMe(state.me);
    only('dash');
    await loadReferrals();
}

// Re-read the totals quietly; reload the list only when something actually changed.
async function refresh({ force = false } = {}) {
    try {
        const me = await get('/ambassador/me');
        const changed = JSON.stringify(me.stats) !== JSON.stringify(state.me.stats);
        state.me = me;
        renderMe(me);
        if (changed || force) await loadReferrals();
        else $('updated').textContent = `Updated ${clock(new Date())}`;
    }
    catch (e) {
        if (e.status === 403) load();   // switched off while the page was open
    }
}

$('refresh').addEventListener('click', () => refresh({ force: true }));
$('retry').addEventListener('click', load);

setInterval(() => { if (state.me && document.visibilityState === 'visible') refresh(); }, REFRESH_MS);
document.addEventListener('visibilitychange', () => { if (state.me && document.visibilityState === 'visible') refresh(); });

if (requireSession()) load();
