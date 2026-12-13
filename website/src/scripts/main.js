import { api, el, link, token, setToken, state, go, notice, button, closePopups } from './lib.js';
import * as a from './views/auth.js';
import * as p from './views/public.js';
import * as u from './views/me.js';
import * as t from './views/teams.js';

// [path, view, needs login]; these paths match the links in the backend's emails
const routes = [
    ['', p.home],
    ['login', a.login],
    ['signup', a.signup],
    ['signup/complete', a.complete],
    ['forgot-password', a.forgot],
    ['reset-password', a.reset],
    ['events', p.events],
    ['events/:x', p.event],
    ['leaderboard', p.leaderboard],
    ['sponsors', p.sponsors],
    ['stay/:x', p.stay],
    ['me', u.me, true],
    ['accommodation', u.accommodation, true],
    ['teams', t.teams, true],
    ['invites', t.teams, true],
    ['teams/:x', t.team, true],
];
let version = 0;

// side menu on small screens
const toggle = document.getElementById('menu');
const menu = (open) => {
    document.body.classList.toggle('menu-open', open);
    toggle.setAttribute('aria-expanded', String(open));
    toggle.textContent = open ? 'Close' : 'Menu';
};
toggle.onclick = () => menu(!document.body.classList.contains('menu-open'));
document.getElementById('shade').onclick = () => menu(false);
addEventListener('keydown', (e) => {
    if (e.key === 'Escape') menu(false);
});

async function render() {
    const current = ++version;
    const path = location.pathname.replace(/^\/|\/$/g, '');
    let param, found;
    for (const r of routes) {
        const m = path.match(new RegExp(`^${r[0].replace(':x', '([^/]+)')}$`));
        if (m) {
            found = r;
            param = m[1];
            break;
        }
    }
    menu(false);
    closePopups();
    if (token() && !state.me) state.me = await api('/me').catch(() => null);
    if (current !== version) return;
    if (found?.[2] && !token()) return go('/login', { replace: true });

    const items = [
        ['Events', '/events'],
        ['Leaderboard', '/leaderboard'],
        ['Sponsors', '/sponsors'],
        ...(state.me
            ? [
                ['Teams', '/teams'],
                ...(state.me.is_nitjsr ? [] : [['Stay', '/accommodation']]),
                ['My pass', '/me'],
            ]
            : [['Log in', '/login']]),
        ...(!state.me ? [['Register', '/signup']] : state.me.paid ? [] : [['Register', '/me']]),
    ];
    const nav = document.getElementById('nav');
    nav.replaceChildren(
        ...items.map(([text, href]) => {
            const n = link(text, href);
            if (text === 'Register') n.className = 'cta';
            else if (href === location.pathname) n.setAttribute('aria-current', 'page');
            return n;
        }),
    );
    if (state.me)
        nav.append(
            button('Log out', async () => {
                await api('/auth/logout', null, 'POST').catch(() => {});
                setToken(null);
                state.me = null;
                go('/');
                notice('Logged out.');
            }),
        );

    const root = el('div');
    document.getElementById('view').replaceChildren(root);
    if (!found)
        return root.append(el('h1', {}, 'Page not found'), link('Go to the home page', '/'));
    try {
        await found[1](root, param);
    } catch (e) {
        if (current !== version) return;
        if (e.status === 401) return go('/login', { replace: true });
        notice(e.message, true);
    }
}

document.addEventListener('click', (e) => {
    const n = e.target.closest('a');
    if (
        !n ||
        n.target ||
        n.origin !== location.origin ||
        n.pathname.startsWith('/files/') ||
        e.ctrlKey ||
        e.metaKey ||
        e.shiftKey
    )
        return;
    e.preventDefault();
    go(n.pathname + n.search);
});
addEventListener('popstate', render);
render();