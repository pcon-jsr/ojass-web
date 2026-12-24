import { api, query, download, fileLink } from '../api.js';
import {
    heading,
    panel,
    table,
    field,
    form,
    modal,
    addButton,
    formGroup,
    button,
    actions,
    el,
    details,
    notice,
    isSuper,
    canEditEvent,
    canCheckIn,
    confirmAction,
    confirmModal,
    confirmDiscard,
    guardUnsaved,
    statuses,
    categories,
    regStatuses,
    date,
    money,
    num,
    link,
    external,
    drawer,
    closeDrawer,
    setCrumbs,
    statusLabel,
    staffLabel,
} from '../ui.js';
import { openScanner } from '../scanner.js';
import { toast } from '../toast.js';
import { coordinatorPicker } from '../coordinator-picker.js';

const base = '/admin/events';
const PAGE = 200; // the most the API returns per request

// Every event, fetched page by page, so a fest is never cut off at one page.
async function allEvents() {
    const all = [];
    for (let page = 0; page < 100; page++) {
        const rows = await api(`${base}${query({ limit: PAGE, offset: page * PAGE })}`);
        all.push(...rows);
        if (rows.length < PAGE)
            break;
    }
    return all;
}

/* ------------------------------------------------------------------ */
/* form helpers                                                        */
/* ------------------------------------------------------------------ */

// text box that suggests categories but accepts a new one
function categoryField(value, existing = []) {
    const node = field('category', 'Category (pick one or type a new one)', {
        required: true,
        minlength: 2,
        maxlength: 60,
        list: 'event-categories',
        autocomplete: 'off',
        value
    });
    const all = [...new Set([...categories, ...existing])];
    node.append(el('datalist', { id: 'event-categories' }, all.map(c => el('option', { value: c }))));
    return node;
}

// the only fields a superadmin sets (plus the coordinators)
const basicFields = (event, existing) => [
    field('name', 'Name', { required: true, minlength: 2, maxlength: 120, value: event.name }),
    categoryField(event.category, existing),
    field('status', 'Status', { options: statuses, value: event.status || 'DRAFT' }),
];

// everything else, filled in by the event coordinator from Manage
function detailFields(e) {
    return [
        formGroup('Banner image', [
            field('file', e.banner_url ? 'Replace banner (PNG, JPG or WebP, max 10 MB)' : 'Banner, required (PNG, JPG or WebP, max 10 MB)', {
                type: 'file',
                required: !e.banner_url,
                accept: 'image/png,image/jpeg,image/webp'
            })
        ]),
        formGroup('About the event', [
            field('venue', 'Venue', { required: true, maxlength: 120, value: e.venue }),
            field('coordinator_name', 'Event coordinator (shown on the event page)', { maxlength: 120, value: e.coordinator_name }),
            field('prize_pool', 'Prize pool (₹)', { type: 'number', min: 0, max: 100000000, step: 1, value: e.prize_pool }),
            field('description', 'Description', { type: 'textarea', maxlength: 20000, value: e.description }),
         //   field('rulebook_url', 'Rulebook link (or upload a PDF under Rulebook and files)', { type: 'url', value: e.rulebook_url }),
        ]),
        formGroup('Registration and team settings', [
            field('is_team_event', 'Entry type', {
                options: [['false', 'Individual'], ['true', 'Team']],
                value: String(e.is_team_event ?? false),
            }),
           // field('max_participants', 'Maximum entries (blank = unlimited)', { type: 'number', min: 1, value: e.max_participants }),
            field('team_size_min', 'Minimum team size', { type: 'number', min: 1, max: 50, value: e.team_size_min }),
            field('team_size_max', 'Maximum team size', { type: 'number', min: 1, max: 50, value: e.team_size_max }),
        ]),
    ];
}

function detailBody({ file, ...d }) {
    const team = d.is_team_event === 'true';
    return {
        ...d,
        is_team_event: team,
        team_size_min: team ? num(d.team_size_min) : null,
        team_size_max: team ? num(d.team_size_max) : null,
        prize_pool: num(d.prize_pool),
        coordinator_name: d.coordinator_name || null,
    };
}

// only what differs from the saved event
const changed = (body, e) => Object.fromEntries(Object.entries(body).filter(([key, value]) => value !== e[key]));

// team size fields only apply to team events
function teamSync(f) {
    const team = f.elements.is_team_event;
    const sync = () => {
        for (const key of ['team_size_min', 'team_size_max']) {
            f.elements[key].disabled = team.value !== 'true';
            f.elements[key].required = team.value === 'true';
        }
    };
    team.addEventListener('change', sync);
    sync();
}

/* ------------------------------------------------------------------ */
/* small formatting helpers                                            */
/* ------------------------------------------------------------------ */

const rupees = v => v == null ? null : money(v * 100);
const yesNo = v => v ? el('span', { class: 'text-green' }, 'Yes') : 'No';
const bytes = n => n == null ? '—' : n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`;
const nowrap = text => el('span', { class: 'nowrap' }, text);

const personRecord = p => ({
    name: p.name,
    username: p.username,
    ojass_id: p.ojass_id,
    email: p.email,
    phone: p.phone,
    gender: p.gender,
    college: p.college,
    is_nitjsr: p.is_nitjsr
});

// volunteers at the check-in desk only see what they need to recognise a person
const deskRecord = p => ({ name: p.name, ojass_id: p.ojass_id, college: p.college });

const entryName = r => r.team ? r.team.name : (r.candidate?.name ?? '—');
const entryHandle = r => r.team ? r.team.team_username : (r.candidate?.username ?? '');
const entryIds = r => r.team
    ? `${r.team.members.length} member${r.team.members.length === 1 ? '' : 's'}`
    : (r.candidate?.ojass_id ?? r.candidate?.username ?? '—');
const entryCell = r => el('span', {}, el('strong', {}, entryName(r)), entryHandle(r) ? el('span', { class: 'muted' }, ` (${entryHandle(r)})`) : null);

/* ------------------------------------------------------------------ */
/* check-in desk + registrations (shared with the volunteer page)      */
/* ------------------------------------------------------------------ */

// Everything about who is registered for one event and who has arrived.
// Returns the pieces; the caller decides where to put them (tabs on the event page, a plain page for volunteers).
//   checkinNode       desk form + list of people already checked in (null when check-in is not open)
//   registrationsNode searchable table with a detail drawer
//   load()            (re)loads registrations and redraws everything
export function workspace(staff, e, { checkinOnly = false, onChange = () => {} } = {}) {
    const path = `${base}/${e.id}`;
    const writable = canCheckIn(staff) && !['DRAFT', 'CANCELLED'].includes(e.status);
    const record = checkinOnly ? deskRecord : personRecord;
    const ws = { path, writable, regs: [], status: '', query: '' };
    let openId = null;

    const regsHost = el('div');
    const checkedHost = el('div');
    const feedbackHost = el('div');
    const shownCount = el('span', { class: 'tabular' });
    const checkedCount = el('span', { class: 'muted tabular' });

    /* ---- actions ---- */

    // Checks a person (or a registration) in and tells the volunteer what happened with a toast.
    // Returns a short line of text for the camera scanner; problems are shown as toasts, not thrown.
    async function check(body) {
        let res;
        try {
            res = await api(`${path}/check-in`, { method: 'POST', body });
        }
        catch (err) {
            const msg = err.message || '';
            if (msg.startsWith('No active registration')) {
                toast({ type: 'error', title: 'Not registered', message: `This participant is not registered for ${e.name}.` });
                return 'Not registered for this event';
            }
            if (msg.startsWith('No candidate')) {
                toast({ type: 'error', title: 'Invalid ticket', message: 'No participant has that OJASS ID.' });
                return 'Invalid ticket';
            }
            toast({ type: 'error', title: 'Check-in failed', message: msg || 'Please try again.' });
            return 'Check-in failed';
        }
        const who = res.scanned
            ? `${res.scanned.name}${res.scanned.ojass_id ? ` · ${res.scanned.ojass_id}` : ''}`
            : (res.team?.name || `Registration #${res.registration_id}`);
        feedbackHost.replaceChildren(feedback(res, who));
        toast(res.already_checked_in
            ? { type: 'warning', title: 'Already checked in', message: who }
            : { type: 'success', title: 'Checked in successfully', message: who });
        await ws.load();
        return res.already_checked_in ? `Already checked in: ${who}` : `Checked in: ${who}`;
    }

    async function undo(r) {
        const ok = await confirmModal({
            title: 'Undo check-in',
            message: `Undo the check-in for ${entryName(r)} (registration #${r.id})?`,
            confirmLabel: 'Undo check-in',
            danger: true
        });
        if (!ok)
            return;
        await api(`${path}/registrations/${r.id}/check-in`, { method: 'DELETE' });
        feedbackHost.replaceChildren();
        await ws.load();
        notice('Check-in undone.');
    }

    function feedback(res, who) {
        const already = res.already_checked_in;
        const stat = (label, value, cls = '') => el('div', {}, el('span', {}, label), el('strong', { class: cls }, value));
        return el(
            'div',
            { class: `feedback-box ${already ? 'warn' : 'success'}`, role: 'status' },
            el('div', {}, el('strong', {}, 'Status: '), `${already ? 'Already checked in' : 'Checked in'} — ${who}`),
            res.scanned?.college ? el('div', { class: 'muted' }, res.scanned.college) : null,
            el('div', { class: 'feedback-grid tabular' },
                stat('Registration ID', res.registration_id, 'mono'),
                stat('Checked in', res.checked_in ? 'Yes' : 'No', res.checked_in ? 'text-green' : ''),
                stat('Already checked in', already ? 'Yes' : 'No', already ? 'text-warn' : ''))
        );
    }

    // Check in / Undo buttons for one registration, or null when nothing can be done
    function rowButtons(r) {
        if (!writable)
            return [];
        return [
            r.status === 'ACTIVE' && !r.checked_in ? button('Check in', () => check({ registration_id: r.id }), { primary: true }) : null,
            r.checked_in ? button('Undo check-in', () => undo(r), { danger: true }) : null
        ].filter(Boolean);
    }

    /* ---- detail drawer ---- */

    function openRegistration(r) {
        const info = {
            registration: `#${r.id}`,
            status: statusLabel(r.status),
            checked_in: yesNo(r.checked_in),
            ...(r.checked_in_at ? { checked_in_at: nowrap(date(r.checked_in_at)) } : {}),
            position: r.position,
            registered: nowrap(date(r.registered_at))
        };
        const body = [];
        if (r.team) {
            info.team = `${r.team.name} (${r.team.team_username})`;
            info.leader = r.team.leader_username;
            body.push(details(info));
            for (const p of r.team.members)
                body.push(el('h3', { class: 'drawer-h' }, p.name), details(record(p)));
        }
        else {
            body.push(details(info));
            if (r.candidate)
                body.push(el('h3', { class: 'drawer-h' }, 'Participant'), details(record(r.candidate)));
        }
        drawer({
            eyebrow: `Registration #${r.id}`,
            title: entryName(r),
            body,
            footer: rowButtons(r),
            onClose: () => { if (openId === r.id) openId = null; }
        });
        openId = r.id;
    }

    /* ---- registrations table ---- */

    const matches = r => {
        const q = ws.query.trim().toLowerCase();
        if (!q)
            return true;
        const hay = [
            r.id, r.team?.name, r.team?.team_username, r.team?.leader_username,
            ...(r.team?.members ?? []).flatMap(m => [m.name, m.ojass_id, m.username]),
            r.candidate?.name, r.candidate?.ojass_id, r.candidate?.username
        ].filter(v => v != null).join(' ').toLowerCase();
        return hay.includes(q);
    };

    function renderRegistrations() {
        const rows = ws.regs.filter(r => (!ws.status || r.status === ws.status) && matches(r));
        regsHost.replaceChildren(table(
            ['ID', 'Participant / team', 'OJASS ID', 'Status', 'Checked in', 'Position', 'Registered', 'Actions'],
            rows.map(r => {
                const buttons = rowButtons(r);
                const cell = buttons.length ? actions(...buttons) : '—';
                if (buttons.length)
                    cell.addEventListener('click', ev => ev.stopPropagation());
                return [r.id, entryCell(r), entryIds(r), statusLabel(r.status), yesNo(r.checked_in), r.position, nowrap(date(r.registered_at)), cell];
            }),
            { onRow: i => openRegistration(rows[i]), empty: ws.regs.length ? 'No registrations match the filters.' : 'No registrations yet.' }
        ));
        shownCount.textContent = `${rows.length} of ${ws.regs.length}`;
    }

    function renderChecked() {
        const rows = ws.regs.filter(r => r.checked_in).sort((a, b) => b.id - a.id);
        checkedHost.replaceChildren(table(
            ['ID', 'Participant / team', 'OJASS ID', 'Action'],
            rows.map(r => {
                const buttons = rowButtons(r);
                const cell = buttons.length ? actions(...buttons) : '—';
                if (buttons.length)
                    cell.addEventListener('click', ev => ev.stopPropagation());
                return [r.id, entryCell(r), entryIds(r), cell];
            }),
            { onRow: i => openRegistration(rows[i]), empty: 'Nobody has been checked in yet.' }
        ));
        checkedCount.textContent = `${rows.length} ${rows.length === 1 ? 'record' : 'records'}`;
    }

    ws.load = async () => {
        ws.regs = await api(`${path}/registrations`);
        renderRegistrations();
        renderChecked();
        // keep an open drawer in step with the new data
        if (openId != null) {
            const fresh = ws.regs.find(r => r.id === openId);
            if (fresh)
                openRegistration(fresh);
            else
                closeDrawer();
        }
        onChange(ws.regs);
    };

    /* ---- registrations panel ---- */

    const search = el('input', { type: 'search', placeholder: 'Search ID, team, name, OJASS ID…', 'aria-label': 'Search registrations' });
    search.addEventListener('input', () => {
        ws.query = search.value;
        renderRegistrations();
    });
    const statusSelect = el('select', { 'aria-label': 'Registration status' },
        [['', 'All statuses'], ...regStatuses.map(s => [s, s])].map(([value, text]) => el('option', { value }, text)));
    statusSelect.addEventListener('change', () => {
        ws.status = statusSelect.value;
        renderRegistrations();
    });

    ws.registrationsNode = el(
        'section',
        { class: 'panel flush' },
        el('div', { class: 'toolbar' },
            el('div', { class: 'toolbar-group' }, search, statusSelect),
            el('div', { class: 'toolbar-group' },
                button('Refresh', () => ws.load()),
                checkinOnly ? null : button('Export CSV', () => download(`${path}/registrations.csv` + query({ status: ws.status }), `${e.slug}-registrations.csv`)))),
        regsHost,
        el('div', { class: 'panel-foot' }, el('span', {}, 'Click a row to see the full registration.'), shownCount)
    );

    /* ---- check-in panels ---- */

    ws.checkinNode = null;
    if (writable) {
        const desk = form([
            field('ojass_id', 'OJASS ID (type or scan)', { required: true, minlength: 3, maxlength: 200, placeholder: 'OJASS2700002', autocomplete: 'off', autocapitalize: 'characters' })
        ], 'Check in', async (d, f) => {
            await check(d);
            f.reset();
            f.elements.ojass_id.focus();
        });
        // phones: scan one ticket after another; each scan checks that person in
        desk.querySelector('.form-actions').append(button('Scan with camera', async () => {
            try {
                await openScanner(code => check({ ojass_id: code }));
                await ws.load();
            }
            catch (err) {
                notice(err.message, true);
            }
        }));
        ws.checkinNode = el(
            'div',
            { class: 'grid-checkin' },
            panel('Check-in desk', {}, desk, feedbackHost),
            panel('Checked in', { actions: checkedCount, flush: true }, checkedHost)
        );
    }

    return ws;
}

/* ------------------------------------------------------------------ */
/* results                                                             */
/* ------------------------------------------------------------------ */

function createResults(staff, e, onData) {
    const path = `${base}/${e.id}/results`;
    const node = el('div', { class: 'stack' });
    let data = null;
    let current = null;
    guardUnsaved(node, () => current?.dirty().length ?? 0);

    async function load() {
        render(await api(path));
    }

    function render(next) {
        data = next;
        const editable = canEditEvent(staff);
        const inputs = new Map();
        const counter = el('span', { class: 'tabular', 'aria-live': 'polite' });

        const rows = data.rows.map(r => {
            let input = r.draft_position;
            if (editable) {
                input = el('input', {
                    type: 'number',
                    min: 1,
                    max: 1000,
                    step: 1,
                    'aria-label': `Draft position for ${r.who}`,
                    placeholder: 'None',
                    value: r.draft_position ?? ''
                });
                input.addEventListener('input', updateCounter);
                inputs.set(r.registration_id, { input, old: r.draft_position });
            }
            return [
                r.registration_id,
                r.who,
                r.people.map(p => `${p.name} (${p.ojass_id ?? p.username})`).join(', '),
                yesNo(r.checked_in),
                input,
                r.position
            ];
        });
        const dirty = () => Array.from(inputs, ([registration_id, { input, old }]) => ({
            registration_id,
            position: num(input.value),
            old
        })).filter(x => x.position !== x.old);

        function updateCounter() {
            const n = dirty().length;
            counter.textContent = `${n} unsaved ${n === 1 ? 'change' : 'changes'}`;
            counter.className = n ? 'tabular text-warn' : 'tabular muted';
        }

        const save = button('Save changed draft positions', async () => {
            if (Array.from(inputs.values()).some(({ input }) => !input.reportValidity()))
                return;
            const entries = dirty().map(({ old, ...x }) => x);
            if (!entries.length) {
                notice('No changes to save.', 'info');
                return;
            }
            if (entries.length > 2000)
                throw Error('Save at most 2000 changes at a time.');
            const saved = await api(path, { method: 'PUT', body: { entries } });
            render(saved);
            notice('Draft saved.');
        }, { primary: true, disabled: !rows.length });

        const publishButton = button(data.results_published ? 'Publish corrections' : 'Publish results', () => publish(), { danger: true });

        current = { dirty, data };
        node.replaceChildren(
            el('div', { class: 'callout' }, data.results_published
                ? 'Results have been published. Draft edits can be published as corrections.'
                : 'Results are not yet public. Blank position clears it. Equal positions are allowed. Save draft changes before publishing.'),
            el('section', { class: 'panel flush' },
                el('div', { class: 'toolbar' },
                    el('div', { class: 'toolbar-group' }, editable ? [save, publishButton] : null, button('Refresh results', async () => {
                        if (await confirmDiscard('Refreshing will discard your unsaved draft positions.'))
                            await load();
                    })),
                    editable ? counter : null),
                table(['ID', 'Entry', 'Members', 'Checked in', 'Draft position', 'Published position'], rows, { empty: 'Nobody is registered yet.' }))
        );
        updateCounter();
        onData(data);
    }

    async function publish() {
        if (!current)
            return;
        if (current.dirty().length)
            throw Error('Save your draft changes before publishing.');
        const again = current.data.results_published;
        const ok = await confirmModal({
            title: again ? 'Publish corrections' : 'Publish results',
            message: el('span', {}, 'Publish the saved positions for ', el('strong', {}, e.name), '? Published positions will be visible to everyone on the website.'),
            confirmLabel: again ? 'Publish corrections' : 'Publish results',
            danger: true
        });
        if (!ok)
            return;
        const published = await api(`${path}/publish`, { method: 'POST' });
        render(published);
        notice('Results published.');
    }

    return { node, load, publish };
}

/* ------------------------------------------------------------------ */
/* events list                                                         */
/* ------------------------------------------------------------------ */

const sortValue = {
    id: e => e.id,
    name: e => e.name,
    category: e => e.category,
    status: e => e.status,
    venue: e => e.venue ?? '',
    banner: e => e.banner_url ? 'Added' : 'Missing',
    registered: e => e.registered_count,
    spots: e => e.spots_left
};

function eventsList(root, rows) {
    const st = { q: '', category: '', status: '', banner: '', size: 25, page: 1, sort: null };
    const holder = el('div');
    const meta = el('span', { class: 'meta tabular' });
    let prev, next;

    const select = (label, options, key) => {
        const s = el('select', { 'aria-label': label }, options.map(([value, text]) => el('option', { value }, text)));
        s.addEventListener('change', () => {
            st[key] = key === 'size' ? Number(s.value) : s.value;
            st.page = 1;
            draw();
        });
        return s;
    };
    const search = el('input', { type: 'search', placeholder: 'Search name, venue, category…', 'aria-label': 'Search events' });
    search.addEventListener('input', () => {
        st.q = search.value;
        st.page = 1;
        draw();
    });
    const cats = [...new Set(rows.map(e => e.category).filter(Boolean))].sort();
    const catSel = select('Category', [['', 'All categories'], ...cats.map(c => [c, c])], 'category');
    const statSel = select('Status', [['', 'All statuses'], ...statuses.map(s => [s, s])], 'status');
    const banSel = select('Banner', [['', 'Banner: all'], ['Added', 'Banner: added'], ['Missing', 'Banner: missing']], 'banner');
    const sizeSel = select('Page size', [10, 25, 50, 100].map(n => [String(n), `${n} / page`]), 'size');
    sizeSel.value = String(st.size);

    const reset = () => {
        Object.assign(st, { q: '', category: '', status: '', banner: '', size: 25, page: 1, sort: null });
        search.value = '';
        catSel.value = statSel.value = banSel.value = '';
        sizeSel.value = '25';
        draw();
    };
    prev = button('Previous', () => { st.page--; draw(); });
    next = button('Next', () => { st.page++; draw(); });

    function openInspect(e) {
        const cap = e.spots_left != null ? e.registered_count + e.spots_left : null;
        const pct = cap ? Math.min(100, Math.round(e.registered_count / cap * 100)) : 0;
        drawer({
            eyebrow: `Event #${e.id}`,
            title: e.name,
            body: [
                e.banner_url ? null : el('div', { class: 'callout warn' }, el('strong', {}, 'Missing banner: '), 'no banner image has been uploaded, so this event stays hidden on the website.'),
                el('div', { class: 'capacity-box tabular' },
                    el('div', { class: 'capacity-line' }, el('strong', {}, 'Capacity'), el('span', {}, cap ? `${e.registered_count} / ${cap} registered (${e.spots_left} spots left)` : `${e.registered_count} registered (no limit)`)),
                    el('div', { class: 'bar', role: 'img', 'aria-label': `${pct}% full` }, el('div', { class: 'bar-fill', style: `width:${pct}%` }))),
                details({
                    slug: e.slug ? el('span', { class: 'mono' }, e.slug) : null,
                    category: e.category,
                    status: statusLabel(e.status),
                    venue: e.venue,
                    banner: e.banner_url ? 'Added' : el('span', { class: 'text-warn' }, 'Missing'),
                    registered: e.registered_count,
                    spots_left: e.spots_left
                })
            ],
            footer: [button('Open event workspace', () => { location.hash = `#events/${e.id}`; }, { primary: true })]
        });
    }

    function draw() {
        const q = st.q.trim().toLowerCase();
        let list = rows.filter(e =>
            (!st.category || e.category === st.category)
            && (!st.status || e.status === st.status)
            && (!st.banner || sortValue.banner(e) === st.banner)
            && (!q || [e.id, e.name, e.category, e.venue, e.status, e.slug].filter(v => v != null).join(' ').toLowerCase().includes(q)));
        if (st.sort) {
            const get = sortValue[st.sort.key], dir = st.sort.dir === 'asc' ? 1 : -1;
            list = [...list].sort((a, b) => {
                const x = get(a), y = get(b);
                if (x == null) return 1;
                if (y == null) return -1;
                return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y))) * dir;
            });
        }
        const pages = Math.max(1, Math.ceil(list.length / st.size));
        st.page = Math.min(Math.max(1, st.page), pages);
        const start = (st.page - 1) * st.size;
        const slice = list.slice(start, start + st.size);

        holder.replaceChildren(table([
            { label: 'ID', key: 'id' },
            { label: 'Name', key: 'name' },
            { label: 'Category', key: 'category' },
            { label: 'Status', key: 'status' },
            { label: 'Venue', key: 'venue' },
            { label: 'Banner', key: 'banner' },
            { label: 'Registered', key: 'registered' },
            { label: 'Spots left', key: 'spots' },
            'Actions'
        ], slice.map(e => {
            const manage = link('Manage', `#events/${e.id}`);
            manage.addEventListener('click', ev => ev.stopPropagation());
            return [
                el('span', { class: 'mono' }, e.id),
                el('strong', {}, e.name),
                e.category,
                statusLabel(e.status),
                e.venue,
                e.banner_url ? 'Added' : el('span', { class: 'text-warn' }, 'Missing'),
                e.registered_count,
                e.spots_left,
                manage
            ];
        }), {
            sort: st.sort,
            onSort: key => {
                st.sort = st.sort?.key === key ? { key, dir: st.sort.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'asc' };
                draw();
            },
            onRow: i => openInspect(slice[i]),
            empty: rows.length ? 'No events match the current filters.' : 'No events yet.'
        }));
        meta.textContent = list.length ? `Showing ${start + 1}–${start + slice.length} of ${list.length}` : 'Showing 0 of 0';
        prev.disabled = st.page <= 1;
        next.disabled = st.page >= pages;
    }

    root.append(el(
        'section',
        { class: 'panel flush' },
        el('div', { class: 'toolbar' },
            el('div', { class: 'toolbar-group' }, search, catSel, statSel, banSel, sizeSel, button('Reset', reset)),
            el('div', { class: 'toolbar-group' }, meta, prev, next)),
        holder
    ));
    draw();
}

export async function events(root, staff, id) {
    if (id) {
        const e = await api(`${base}/${id}`);
        await eventDetail(root, staff, e);
        return;
    }
    const bar = heading(root, isSuper(staff) ? 'Events' : 'My events');
    const rows = await allEvents();
    if (isSuper(staff)) {
        bar.append(addButton('Create event', async () => {
            const staffList = await api('/admin/staff');
            const coordinators = coordinatorPicker(staffList);
            modal('Create event', [
                field('slug', 'Slug (used in the web address)', {
                    required: true,
                    pattern: '[a-z0-9]+(-[a-z0-9]+)*',
                    minlength: 3,
                    maxlength: 80,
                }),
                ...basicFields({}, rows.map(e => e.category)),
                coordinators.node
            ], 'Create event', async (d, close) => {
                const created = await api(base, { method: 'POST', body: { ...d, coordinator_ids: coordinators.read() } });
                close();
                if (!root.isConnected)
                    return;
                history.pushState(null, '', `#events/${created.id}`);
                root.replaceChildren();
                await eventDetail(root, staff, created, staffList);
                notice('Event created. The coordinator can now fill in the rest.');
            }, { wide: true });
        }));
    }
    eventsList(root, rows);
}

/* ------------------------------------------------------------------ */
/* one event                                                           */
/* ------------------------------------------------------------------ */

async function eventDetail(root, staff, e, staffList = null) {
    const path = `${base}/${e.id}`;
    staffList ??= isSuper(staff) ? await api('/admin/staff') : [];
    setCrumbs([{ label: isSuper(staff) ? 'Events' : 'My events', href: '#events' }, { label: e.name }]);

    const host = el('div', { class: 'stack' });
    root.append(host);

    let tab = 'overview';
    let ws, results, header, overview;
    let panels = {};

    /* ---- header: title, numbers, tabs ---- */

    function renderHeader() {
        const edit = canEditEvent(staff);
        const checked = ws.regs.filter(r => r.checked_in).length;
        const published = results.published;
        const tabs = [['overview', 'Overview'], ...(ws.writable ? [['checkin', 'Check-in']] : []), ['registrations', 'Registrations'], ['results', 'Results']];
        const cell = (label, value) => el('div', { class: 'summary-cell' }, `${label}: `, el('strong', {}, value));

        const bar = el('nav', { class: 'tabs', role: 'tablist' }, tabs.map(([key, label]) => {
            const b = el('button', {
                type: 'button',
                role: 'tab',
                class: key === tab ? 'tab-btn active' : 'tab-btn',
                'data-tab': key,
                'aria-selected': String(key === tab)
            }, label);
            b.addEventListener('click', () => go(key));
            return b;
        }));

        header.replaceChildren(
            el('div', { class: 'event-header-top' },
                el('div', { class: 'event-title-row' }, el('h1', {}, e.name), el('span', { class: 'mono muted' }, e.slug), statusLabel(e.status)),
                el('div', { class: 'header-actions' },
                    edit ? button(e.banner_url ? 'Edit details' : 'Add details and banner', editDetails) : null,
                    isSuper(staff) ? button('Edit name, category, status', editBasics) : null,
		    isSuper(staff) ? button('Delete event', deleteEvent, { danger: true }) : null,
                    edit ? button(published ? 'Publish corrections' : 'Publish results', async () => {
                        go('results');
                        await results.publish();
                    }, { primary: true }) : null)),
            el('div', { class: 'summary-row tabular' },
                cell('Registered', `${e.registered_count ?? ws.regs.length} / ${e.max_participants ?? '∞'}`),
                cell('Prize pool', rupees(e.prize_pool) ?? '—'),
                cell('Checked in', String(checked)),
                cell('Results', published ? 'Published' : 'Draft')),
            bar
        );
    }

    function go(name) {
        tab = name;
        for (const [key, node] of Object.entries(panels))
            node.hidden = key !== name;
        for (const b of header.querySelectorAll('.tab-btn')) {
            const on = b.dataset.tab === name;
            b.classList.toggle('active', on);
            b.setAttribute('aria-selected', String(on));
        }
        if (name === 'checkin')
            panels.checkin.querySelector('input[name="ojass_id"]')?.focus();
    }

    /* ---- editing ---- */

    function editDetails() {
        modal(`Details for ${e.name}`, detailFields(e), 'Save details', async (d, close, f) => {
            const body = changed(detailBody(d), e);
            if (Object.keys(body).length)
                e = await api(path, { method: 'PATCH', body });
            const file = f.elements.file.files[0];
            if (file) {
                const data = new FormData();
                data.append('file', file);
                e = await api(`${path}/banner`, { method: 'PUT', body: data });
            }
            close();
            await refresh(e);
            notice('Event updated.');
        }, { wide: true, setup: teamSync });
    }

    async function editBasics() {
        // saving rebuilds the whole page, which would wipe unsaved draft positions
        if (!(await confirmDiscard('Changing the name, category or status reloads this page and discards your unsaved draft positions.')))
            return;
        const existing = await allEvents();
        modal(`Edit ${e.name}`, basicFields(e, existing.map(x => x.category)), 'Save', async (d, close) => {
            const updated = await api(path, { method: 'PATCH', body: changed(d, e) });
            close();
            // name and status change what the page offers (tabs, check-in), so rebuild it all
            e = updated;
            setCrumbs([{ label: isSuper(staff) ? 'Events' : 'My events', href: '#events' }, { label: e.name }]);
            await build();
            notice('Event updated.');
        });
    }
	async function deleteEvent() {
	    const ok = await confirmModal({
		title: 'Delete event',
		message: `Permanently delete ${e.name}, including its banner and files? This cannot be undone.`,
		confirmLabel: 'Delete event',
		danger: true
	    });
	    if (!ok)
		return;
	    await api(path, { method: 'DELETE' });
	    host.remove(); // drops any unsaved-results guard, so leaving does not prompt
	    location.hash = '#events';
	    notice('Event deleted.');
	}
    // re-read the event (or take the updated one a write returned) and redraw what depends on it
    async function refresh(updated) {
        e = updated ?? await api(path);
        renderHeader();
        renderOverview();
        go(tab);
    }

    /* ---- overview tab ---- */

    function renderOverview() {
        const edit = canEditEvent(staff);
        const src = e.banner_url && fileLink(e.banner_url);
        const kv = details({
            category: e.category,
            venue: e.venue,
            prize_pool: rupees(e.prize_pool),
            entry_type: e.is_team_event ? `Team of ${e.team_size_min} to ${e.team_size_max}` : 'Individual',
            max_entries: e.max_participants ?? 'Unlimited',
            registered: e.registered_count,
            status: statusLabel(e.status),
            coordinator: e.coordinator_name,
            description: e.description,
            rulebook: e.rulebook_url ? external('Open rulebook', e.rulebook_url) : null
        });

        const assigned = e.coordinator_ids.map(cid => staffList.find(s => s.id === cid) ?? { id: cid, username: `#${cid}` });
        const coordinators = panel('Coordinators', {
            actions: isSuper(staff) ? button('Edit coordinators', () => {
                const picker = coordinatorPicker(staffList, e.coordinator_ids);
                modal('Edit coordinators', [picker.node], 'Save coordinators', async (d, close) => {
                    const updated = await api(`${path}/coordinators`, { method: 'PUT', body: { staff_ids: picker.read() } });
                    close();
                    await refresh(updated);
                    notice('Coordinators updated.');
                }, { wide: true });
            }) : null
        }, assigned.length
            ? el('ul', { class: 'people' }, assigned.map(s => el('li', {}, el('strong', {}, staffLabel(s)), staffLabel(s) !== s.username ? el('span', { class: 'muted' }, ` @${s.username}`) : null)))
            : el('p', { class: 'muted' }, 'No coordinators assigned.'));

        const files = panel('Rulebook and files', {
            actions: edit ? button('+ Upload file', () => {
                modal('Upload file', [
                    field('title', 'Title', { required: true, maxlength: 120 }),
                    field('kind', 'Kind', { options: ['MATERIAL', 'RULEBOOK'] }),
                    field('file', 'File', { type: 'file', required: true, accept: '.pdf,.png,.jpg,.jpeg,.docx,.pptx,.xlsx,.txt' })
                ], 'Upload material', async (d, close, f) => {
                    await api(`${path}/materials`, { method: 'POST', body: new FormData(f) });
                    close();
                    await refresh();
                    notice('Material uploaded.');
                });
            }) : null,
            flush: true
        }, table(['File', 'Size', 'Actions'], e.materials.map(m => [
            el('span', {},
                el('span', { class: 'file-title' }, m.title),
                el('span', { class: 'file-sub' }, fileLink(m.url) ? external(m.original_name, fileLink(m.url)) : 'Unavailable', ` · ${m.kind.toLowerCase()} · `, nowrap(date(m.created_at)))),
            nowrap(bytes(m.size)),
            edit ? button('Delete', async () => {
                if (!confirmAction(`Delete ${m.title}?`))
                    return;
                await api(`${path}/materials/${m.id}`, { method: 'DELETE' });
                await refresh();
                notice('Material deleted.');
            }, { danger: true }) : '—'
        ]), { empty: 'No files uploaded.' }));

        overview.replaceChildren(el('div', { class: 'grid-overview' },
            panel('Event details', {},
                src ? el('img', { class: 'banner-preview', src, alt: `Banner for ${e.name}` })
                    : el('div', { class: 'banner-placeholder' }, 'No banner yet. This event stays hidden on the website until one is uploaded.'),
                kv),
            el('div', { class: 'col' }, coordinators, files)));
    }

    /* ---- build everything ---- */

    async function build() {
        closeDrawer();
        header = el('section', { class: 'event-header' });
        overview = el('div');
        ws = workspace(staff, e, { onChange: () => header.isConnected && renderHeader() });
        results = createResults(staff, e, data => {
            results.published = data.results_published;
            if (header.isConnected)
                renderHeader();
        });
        results.published = !!e.results_published;

        panels = {
            overview,
            ...(ws.writable ? { checkin: ws.checkinNode } : {}),
            registrations: ws.registrationsNode,
            results: results.node
        };
        if (!panels[tab])
            tab = 'overview';
        host.replaceChildren(header, ...Object.values(panels));
        renderOverview();
        renderHeader();
        go(tab);
        await Promise.all([ws.load(), results.load()]);
    }

    await build();
}
