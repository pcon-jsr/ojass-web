import { api, session, saveSession, clearSession } from './api.js';
import { notice, run, el, button } from './ui.js';
import { dashboard, audit, account } from './views/overview.js';
import { events } from './views/events.js';
import { checkin } from './views/checkin.js';
import { candidates } from './views/candidates.js';
import { payments } from './views/payments.js';
import { accommodation } from './views/accommodation.js';
import { sponsors } from './views/sponsors.js';
import { staffView } from './views/staff.js';

const views = {
    dashboard,
    events,
    checkin,
    candidates,
    payments,
    accommodation,
    sponsors,
    staff: staffView,
    audit,
    account
};
// every role also gets Account, so people can change their own password
const access = {
    // superadmins check people in from each event's page
    SUPERADMIN: Object.keys(views).filter(v => v !== 'checkin'),
    EVENT_COORDINATOR: ['events', 'account'],
    VOLUNTEER: ['checkin', 'account'],
    VIEWER: [
        'dashboard',
        'events',
        'candidates',
        'payments',
        'accommodation',
        'sponsors',
        'account'
    ]
};
const $ = id => document.getElementById(id);
let staff = null, renderVersion = 0;

function showLogin() {
    staff = null;
    renderVersion++;
    $('app').hidden = true;
    $('view').replaceChildren();
    $('login').hidden = false;
    $('boot').hidden = true;
}

function showApp() {
    $('login').hidden = true;
    $('boot').hidden = true;
    $('app').hidden = false;
    $('identity').textContent = `${staff.username} · ${staff.role}`;
    for (const a of $('nav').querySelectorAll('a'))
        a.hidden = !(access[staff.role] || ['account']).includes(a.dataset.view);
    render();
}

const navSelect = $('nav-select');
navSelect.addEventListener('change', () => { location.hash = navSelect.value; });

// mobile dropdown mirrors the visible nav links
function syncNavSelect(view) {
    navSelect.replaceChildren(...Array.from($('nav').querySelectorAll('a'))
        .filter(a => !a.hidden)
        .map(a => el('option', { value: a.dataset.view }, a.textContent)));
    navSelect.value = view;
}

async function render() {
    if (!staff)
        return;
    const version = ++renderVersion;
    const allowed = access[staff.role] || ['account'];
    const [requested, id] = location.hash.slice(1).split('/');
    const view = allowed.includes(requested) ? requested : allowed[0];
    for (const a of $('nav').querySelectorAll('a')) {
        if (a.dataset.view === view)
            a.setAttribute('aria-current', 'page');
        else
            a.removeAttribute('aria-current');
    }
    syncNavSelect(view);
    const root = el('div');
    $('view').replaceChildren(root);
    try {
        if (id && ['events', 'checkin', 'candidates'].includes(view) && !/^\d+$/.test(id))
            throw Error('Invalid record ID.');
        await views[view](root, staff, id);
    }
    catch (e) {
        if (version === renderVersion && staff) {
            notice(e.message, true);
            root.append(el('p', {}, 'Unable to load this view.'), button('Retry', render));
        }
    }
}

$('login-form').addEventListener('submit', e => {
    e.preventDefault();
    const f = e.currentTarget;
    run(f.querySelector('button'), async () => {
        const data = await api('/admin/auth/login', {
            method: 'POST',
            body: Object.fromEntries(new FormData(f)),
            anonymous: true
        });
        saveSession(data);
        staff = data.staff;
        f.reset();
        showApp();
    });
});

$('logout').addEventListener('click', () => run($('logout'), async () => {
    try {
        await api('/admin/auth/logout', { method: 'POST' });
    }
    finally {
        clearSession();
        showLogin();
    }
}));

window.addEventListener('hashchange', () => {
    notice();
    render();
});

window.addEventListener('session-expired', () => {
    showLogin();
    notice('Session expired. Please sign in again.', true);
});

async function boot() {
    if (!session()?.token) {
        showLogin();
        return;
    }
    if (new Date(session().expires_at) <= new Date()) {
        clearSession();
        showLogin();
        notice('Session expired. Please sign in again.', true);
        return;
    }
    try {
        staff = await api('/admin/me');
        showApp();
    }
    catch (e) {
        showLogin();
        notice(e.message, true);
    }
}

boot();