import { api, session, saveSession, clearSession } from './api.js';
import { notice, run, el, button, setCrumbs, closeDrawer, hasUnsaved, confirmDiscard } from './ui.js';
import { dashboard, audit, account, changePassword } from './views/overview.js';
import { events } from './views/events.js';
import { checkin } from './views/checkin.js';
import { candidates } from './views/candidates.js';
import { ambassadors } from './views/ambassadors.js';
import { payments } from './views/payments.js';
import { accommodation } from './views/accommodation.js';
import { sponsors } from './views/sponsors.js';
import { staffView } from './views/staff.js';

const views = {
    dashboard,
    events,
    checkin,
    candidates,
    ambassadors,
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
        'ambassadors',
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
    closeDrawer();
    setMenu(false);
    $('login').hidden = false;
    $('boot').hidden = true;
}

function showApp() {
    $('login').hidden = true;
    $('boot').hidden = true;
    $('app').hidden = false;
    const who = staff.name || staff.username;
    $('identity').textContent = who;
    $('identity-role').textContent = staff.role.replace('_', ' ').toLowerCase();
    $('user-name').textContent = who;
    $('user-role').textContent = staff.role.replace('_', ' ').toLowerCase();
    $('user-avatar').textContent = who.charAt(0).toUpperCase();
    setUserMenu(false);
    for (const a of $('nav').querySelectorAll('a'))
        a.hidden = !(access[staff.role] || ['account']).includes(a.dataset.view);
    render();
}

// account menu in the top bar
function setUserMenu(open) {
    if (open)
        setMenu(false);
    $('user-pop').hidden = !open;
    $('user-btn').setAttribute('aria-expanded', String(open));
}
$('user-btn').addEventListener('click', e => {
    e.stopPropagation();
    setUserMenu($('user-pop').hidden);
});
$('user-pop').addEventListener('click', e => {
    if (e.target.closest('a, button'))
        setUserMenu(false);
});
document.addEventListener('click', e => {
    if (!e.target.closest('.user-menu'))
        setUserMenu(false);
});
document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !$('user-pop').hidden) {
        setUserMenu(false);
        $('user-btn').focus();
    }
});
$('menu-password').addEventListener('click', changePassword);

// phones: the sidebar slides in from the Menu button
const menuButton = $('menu-btn');
function setMenu(open) {
    if (open)
        setUserMenu(false);
    $('nav').classList.toggle('open', open);
    menuButton.setAttribute('aria-expanded', String(open));
}
menuButton.addEventListener('click', () => setMenu(!$('nav').classList.contains('open')));
$('nav').addEventListener('click', e => {
    if (e.target.closest('a'))
        setMenu(false);
});
// a tap anywhere else closes the sidebar
document.addEventListener('click', e => {
    if (!e.target.closest('#nav, #menu-btn'))
        setMenu(false);
});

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
    setMenu(false);
    closeDrawer();
    setCrumbs();
    const root = el('div');
    $('view').replaceChildren(root);
    try {
        if (id && ['events', 'checkin', 'candidates', 'ambassadors'].includes(view) && !/^\d+$/.test(id))
            throw Error('Invalid record ID.');
        await views[view](root, staff, id);
    }
    catch (e) {
        if (version === renderVersion && staff) {
            notice(e.message, true);
            root.append(el('p', { class: 'empty' }, 'Unable to load this view.'), button('Retry', render));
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
    if (!(await confirmDiscard('You have unsaved changes that will be lost if you sign out.')))
        return;
    try {
        await api('/admin/auth/logout', { method: 'POST' });
    }
    finally {
        clearSession();
        showLogin();
    }
}));

// Moving to another page with unsaved edits: put the old address back, ask, and only then go.
let leaving = false;
window.addEventListener('hashchange', async e => {
    if (leaving) {
        leaving = false;
    }
    else if (hasUnsaved()) {
        const target = location.hash;
        history.replaceState(null, '', e.oldURL);
        if (await confirmDiscard()) {
            leaving = true;
            location.hash = target;
        }
        return;
    }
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