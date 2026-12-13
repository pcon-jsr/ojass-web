import {
    api,
    el,
    link,
    table,
    title,
    num,
    date,
    button,
    notice,
    refresh,
    state,
    ask,
} from '../lib.js';

const external = (text, href) => el('a', { href, target: '_blank', rel: 'noopener' }, text);
const eventCards = (items) =>
    items.length
        ? el(
            'div',
            { class: 'grid' },
            items.map((e) =>
                el(
                    'a',
                    { class: 'card', href: `/events/${e.slug}` },
                    el('span', { class: 'tag' }, e.category.toLowerCase()),
                    el('h3', {}, e.name),
                    el('span', {}, date(e.start_at)),
                    el('span', {}, e.venue),
                    el('b', {}, `${e.is_team_event ? 'Team' : 'Solo'} event, view details →`),
                ),
            ),
        )
        : el('p', { class: 'empty' }, 'Events will be announced soon.');
const sponsorGrid = (items) =>
    el(
        'div',
        { class: 'grid logos' },
        items.map((s) => {
            const body = [
                s.logo_url
                    ? el('img', { src: new URL(s.logo_url).pathname, alt: s.name })
                    : el('strong', {}, s.name),
                el('span', {}, s.tier.toLowerCase()),
            ];
            return s.website_url
                ? el(
                    'a',
                    { class: 'card', href: s.website_url, target: '_blank', rel: 'noopener' },
                    body,
                )
                : el('div', { class: 'card' }, body);
        }),
    );

export async function home(root) {
    const main = el(
        'a',
        { class: 'cta', href: state.me ? '/me' : '/signup' },
        state.me ? 'Open my pass' : 'Register now',
    );
    root.append(
        el(
            'section',
            { class: 'hero' },
            el('p', {}, 'NIT Jamshedpur presents'),
            el('h1', {}, 'OJASS ’27'),
            el(
                'p',
                {},
                'Our annual technical fest. Build, compete and meet people who love making things.',
            ),
            el(
                'div',
                { class: 'center' },
                main,
                el('a', { class: 'cta light', href: '/events' }, 'Explore events'),
            ),
        ),
    );
    const [items, backers] = await Promise.all([
        api('/events?limit=6'),
        api('/sponsors').catch(() => []),
    ]);
    root.append(
        el('h2', {}, 'Featured events'),
        eventCards(items),
        el(
            'p',
            { class: 'center' },
            el('a', { class: 'cta dark', href: '/events' }, 'See all events'),
        ),
        el('h2', {}, 'How to take part'),
        el(
            'ol',
            { class: 'grid steps' },
            [
                ['Sign up', 'Create your account with your email.'],
                ['Get your OJASS ID', 'Pay the fest fee from your pass page.'],
                ['Compete', 'Register solo or with your team.'],
            ].map(([h, t]) => el('li', { class: 'card' }, el('h3', {}, h), el('span', {}, t))),
        ),
    );
    if (backers.length) root.append(el('h2', {}, 'Our sponsors'), sponsorGrid(backers));
}

export async function events(root) {
    const items = await api('/events?limit=100');
    const search = el('input', {
        type: 'search',
        placeholder: 'Search events',
        'aria-label': 'Search events',
    });
    const category = el(
        'select',
        { 'aria-label': 'Category' },
        el('option', { value: '' }, 'All categories'),
        [...new Set(items.map((e) => e.category))].map((c) =>
            el('option', { value: c }, c.toLowerCase()),
        ),
    );
    const out = el('div');
    const draw = () =>
        out.replaceChildren(
            eventCards(
                items.filter(
                    (e) =>
                        (!category.value || e.category === category.value) &&
                        e.name.toLowerCase().includes(search.value.toLowerCase()),
                ),
            ),
        );
    search.oninput = category.onchange = draw;
    draw();
    root.append(
        title('Events', 'Pick what you want to compete in'),
        el('div', { class: 'filters' }, search, category),
        out,
    );
}

export async function event(root, slug) {
    const e = await api(`/events/${encodeURIComponent(slug)}`);
    const done = (msg) => {
        refresh();
        notice(msg);
    };
    let action = el('a', { class: 'cta', href: '/login' }, 'Log in to register');
    if (e.is_team_event)
        action = el('a', { class: 'cta', href: '/teams' }, 'Register from your team page');
    else if (state.me) {
        const mine = (await api('/me/registrations')).find((r) => r.event.id === e.id && !r.team);
        const path = `/events/${e.id}/registration`;
        action = mine
            ? button('Withdraw', async () => {
                if (!(await ask(`Withdraw from ${e.name}?`, 'Withdraw'))) return;
                await api(path, null, 'DELETE');
                done('Withdrawn.');
            })
            : button('Register', async () => {
                await api(path, null, 'POST');
                done('Registered.');
            });
    }
    const files = [
        ...(e.rulebook_url ? [{ title: 'Rulebook', url: e.rulebook_url }] : []),
        ...e.materials,
    ];
    root.append(
        title(e.name, e.category),
        el('p', { class: 'center' }, action),
        el(
            'dl',
            { class: 'grid facts' },
            [
                ['Starts', date(e.start_at)],
                ['Ends', date(e.end_at)],
                ['Venue', e.venue],
                ['Register by', date(e.registration_deadline)],
                [
                    'Entry',
                    e.is_team_event ? `Team of ${e.team_size_min} to ${e.team_size_max}` : 'Solo',
                ],
                ...(e.spots_left != null ? [['Spots left', e.spots_left]] : []),
            ].map(([k, v]) => el('div', { class: 'card' }, el('dt', {}, k), el('dd', {}, v))),
        ),
        el('h2', {}, 'About this event'),
        el('p', { class: 'prose' }, e.description),
    );
    if (files.length)
        root.append(
            el('h2', {}, 'Files'),
            el(
                'div',
                { class: 'center' },
                files.map((f) =>
                    /^(https?:|\/)/.test(f.url)
                        ? el(
                            'a',
                            { class: 'cta dark', href: f.url, target: '_blank', rel: 'noopener' },
                            f.title,
                        )
                        : el('span', {}, f.title),
                ),
            ),
        );
    if (e.prizes.length)
        root.append(
            el('h2', {}, 'Points'),
            table(
                ['Position', 'Points'],
                e.prizes.map((p) => [p.position, p.points]),
            ),
        );
    if (e.results_published)
        root.append(
            el('h2', {}, 'Results'),
            table(
                ['Position', 'Name', 'Members'],
                (await api(`/events/${e.slug}/results`)).map((r) => [
                    r.position,
                    r.name,
                    r.members.join(', '),
                ]),
            ),
        );
}

export async function leaderboard(root) {
    const rows = await api('/leaderboard/individual');
    root.append(
        title('Leaderboard', 'Individual standings'),
        table(
            ['Rank', 'Name', 'College', 'Points'],
            rows.map((r) => [r.rank, r.name, r.college, r.points]),
            'No points awarded yet.',
        ),
    );
}

export async function sponsors(root) {
    const rows = await api('/sponsors');
    root.append(
        title('Sponsors', 'The people backing the fest'),
        rows.length
            ? sponsorGrid(rows)
            : el('p', { class: 'empty' }, 'Sponsors will be announced soon.'),
    );
}

export async function stay(root, qr) {
    const a = await api(`/accommodation/scan/${encodeURIComponent(qr)}`);
    root.append(
        title(a.name, `${a.ojass_id}, ${a.college}`),
        el(
            'div',
            { class: 'pass' },
            el('b', {}, a.allotted ? `${a.hostel}, ${a.room_number}` : 'Not allotted'),
            a.notes || '',
        ),
    );
}