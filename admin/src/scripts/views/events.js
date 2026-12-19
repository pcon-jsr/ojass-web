import { api, query, download, fileLink } from '../api.js';
import {
    heading,
    section,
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
    statuses,
    categories,
    regStatuses,
    date,
    money,
    num,
    link,
    external,
    paginated,
} from '../ui.js';
import { openScanner } from '../scanner.js';
import { toast } from '../toast.js';

const base = '/admin/events';

// full-width box in the event page grid
const wide = s => (s.classList.add('wide'), s);

function coordinatorField(staff, ids = []) {
    const select = el('select', {
        name: 'staff_ids',
        multiple: true,
        size: Math.min(7, Math.max(2, staff.length))
    });
    for (const s of staff.filter(s => s.role === 'EVENT_COORDINATOR')) {
        const o = el('option', { value: s.id }, `${s.username} (#${s.id})`);
        o.selected = ids.includes(s.id);
        select.append(o);
    }
    return {
        node: el('label', { class: 'form-field full-width' }, el('span', {}, 'Coordinators (Ctrl/Cmd to select multiple)'), select),
        read: () => Array.from(select.selectedOptions, o => Number(o.value))
    };
}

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
            field('file', e.banner_url ? 'Replace banner (PNG, JPG or WebP, max 3 MB)' : 'Banner, required (PNG, JPG or WebP, max 3 MB)', {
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
            field('rulebook_url', 'Rulebook link (or upload a PDF under Rulebook and files)', { type: 'url', value: e.rulebook_url }),
        ]),
        formGroup('Registration and team settings', [
            field('is_team_event', 'Entry type', {
                options: [['false', 'Individual'], ['true', 'Team']],
                value: String(e.is_team_event ?? false),
            }),
            field('max_participants', 'Maximum entries (blank = unlimited)', { type: 'number', min: 1, value: e.max_participants }),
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
        max_participants: num(d.max_participants),
        prize_pool: num(d.prize_pool),
        coordinator_name: d.coordinator_name || null,
        rulebook_url: d.rulebook_url || null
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

const rupees = v => v == null ? null : money(v * 100);

function person(p) {
    return details({
        name: p.name,
        username: p.username,
        ojass_id: p.ojass_id,
        email: p.email,
        phone: p.phone,
        gender: p.gender,
        college: p.college,
        is_nitjsr: p.is_nitjsr
    });
}

function roster(r, person) {
    if (r.team)
        return el('details', {}, el('summary', {}, `${r.team.name} (${r.team.team_username})`), el('p', {}, `Leader: ${r.team.leader_username}`), r.team.members.map(p => person(p)));
    return r.candidate ? el('details', {}, el('summary', {}, `${r.candidate.name} (${r.candidate.ojass_id ?? r.candidate.username})`), person(r.candidate)) : '—';
}

const personAtDesk = p => details({ name: p.name, ojass_id: p.ojass_id, college: p.college });

export async function registrations(root, staff, e, { checkinOnly = false } = {}) {
    const show = checkinOnly ? personAtDesk : person;
    const path = `${base}/${e.id}`, content = el('div'), last = el('div');
    let status = '';
    const writable = canCheckIn(staff) && !['DRAFT', 'CANCELLED'].includes(e.status);
    async function load() {
        const rows = await api(`${path}/registrations` + query({ status }));
        content.replaceChildren(table([
            'Registration',
            'Participant / team',
            'Status',
            'Checked in',
            'Position',
            'Registered',
            'Actions'
        ], rows.map(r => [
            r.id,
            roster(r, show),
            r.status,
            r.checked_in,
            r.position,
            date(r.registered_at),
            writable ? actions(r.status === 'ACTIVE' && !r.checked_in ? button('Check in', async () => {
                await check({ registration_id: r.id });
            }) : null, r.checked_in ? button('Undo check-in', async () => {
                if (!confirmAction(`Undo check-in for registration #${r.id}?`))
                    return;
                const res = await api(`${path}/registrations/${r.id}/check-in`, { method: 'DELETE' });
                last.replaceChildren(details({ registration_id: res.registration_id, checked_in: res.checked_in }));
                await load();
                notice('Check-in undone.');
            }, { danger: true }) : null) : '—'
        ])));
    }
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
        last.replaceChildren(details({
            registration_id: res.registration_id,
            checked_in: res.checked_in,
            already_checked_in: res.already_checked_in
        }), roster({ candidate: res.scanned, team: res.team }, show));
        const who = res.scanned ? `${res.scanned.name}${res.scanned.ojass_id ? ` · ${res.scanned.ojass_id}` : ''}` : (res.team?.name || `Registration #${res.registration_id}`);
        toast(res.already_checked_in
            ? { type: 'warning', title: 'Already checked in', message: who }
            : { type: 'success', title: 'Checked in successfully', message: who });
        await load();
        return res.already_checked_in ? `Already checked in: ${who}` : `Checked in: ${who}`;
    }
    if (writable)
        root.append(section('Check in', form([
            field('ojass_id', 'OJASS ID (type or use keyboard scanner)', {
                required: true,
                minlength: 3,
                maxlength: 200
            })
        ], 'Check in', async (d, f) => {
            await check(d);
            f.reset();
            f.elements.ojass_id.focus();
        }), actions(button('Scan with camera', async () => {
            // phones: scan one ticket after another; each scan checks that person in
            try {
                await openScanner(code => check({ ojass_id: code }));
                await load();
            }
            catch (err) { notice(err.message, true); }
        }, { primary: true })), last));
    root.append(wide(section('Registrations', form([field('status', 'Status', { options: [['', 'All'], ...regStatuses] })], 'Filter', async (d) => {
        status = d.status;
        await load();
    }, { variant: 'filter' }), actions(button('Refresh', load), checkinOnly ? null : button('Export CSV', () => download(`${path}/registrations.csv` + query({ status }), `${e.slug}-registrations.csv`))), content)));
    await load();
}

async function results(root, staff, e, onPublish) {
    const path = `${base}/${e.id}/results`, container = el('div');
    async function load() {
        render(await api(path));
    }

    function render(data) {
        const editable = canEditEvent(staff);
        const inputs = new Map();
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
                inputs.set(r.registration_id, { input, old: r.draft_position });
            }
            return [
                r.registration_id,
                r.who,
                r.people.map(p => `${p.name} (${p.ojass_id ?? p.username})`).join(', '),
                r.checked_in,
                input,
                r.position
            ];
        });
        const dirty = () => Array.from(inputs, ([registration_id, { input, old }]) => ({
            registration_id,
            position: num(input.value),
            old
        })).filter(x => x.position !== x.old);
        const save = button('Save changed draft positions', async () => {
            if (Array.from(inputs.values()).some(({ input }) => !input.reportValidity()))
                return;
            const entries = dirty().map(({ old, ...x }) => x);
            if (!entries.length) {
                notice('No changes to save.');
                return;
            }
            if (entries.length > 2000)
                throw Error('Save at most 2000 changes at a time.');
            const saved = await api(path, { method: 'PUT', body: { entries } });
            render(saved);
            notice('Draft saved.');
        }, { primary: true, disabled: !rows.length });
        const publish = button(data.results_published ? 'Publish corrections' : 'Publish results', async () => {
            if (dirty().length)
                throw Error('Save your draft changes before publishing.');
            if (!confirmAction('Publish the saved positions? Results will be public.'))
                return;
            const published = await api(`${path}/publish`, { method: 'POST' });
            render(published);
            await onPublish(published);
            notice('Results published.');
        }, { danger: true });
        container.replaceChildren(el('p', {}, data.results_published ? 'Results have been published. Draft edits can be published as corrections.' : 'Results are not yet public.'), table([
            'Registration',
            'Entry',
            'Members',
            'Checked in',
            'Draft position',
            'Published position'
        ], rows), editable ? actions(save, publish) : null);
    }
    root.append(wide(section('Results', el('p', { class: 'muted' }, 'Blank position clears it. Equal positions are allowed. Save draft changes before publishing.'), button('Refresh results', load), container)));
    await load();
}

export async function events(root, staff, id) {
    if (id) {
        const e = await api(`${base}/${id}`);
        await eventDetail(root, staff, e);
        return;
    }
    heading(root, isSuper(staff) ? 'Events' : 'My events');
    if (isSuper(staff)) {
        const add = addButton('Create event', async () => {
            const [staffList, existing] = await Promise.all([api('/admin/staff'), api(`${base}?limit=200`)]);
            const coordinators = coordinatorField(staffList);
            modal('Create event', [
                field('slug', 'Slug (used in the web address)', {
                    required: true,
                    pattern: '[a-z0-9]+(-[a-z0-9]+)*',
                    minlength: 3,
                    maxlength: 80,
                }),
                ...basicFields({}, existing.map(e => e.category)),
                coordinators.node
            ], 'Create event', async ({ staff_ids, ...d }, close) => {
                const created = await api(base, { method: 'POST', body: { ...d, coordinator_ids: coordinators.read() } });
                close();
                if (!root.isConnected) return;
                history.pushState(null, '', `#events/${created.id}`);
                root.replaceChildren();
                await eventDetail(root, staff, created, staffList);
                notice('Event created. The coordinator can now fill in the rest.');
            }, { wide: true });
        });
        root.append(el('div', { class: 'toolbar' }, add));
    }
    await paginated(root, [], p => api(base + query(p)), rows => table([
        'ID',
        'Name',
        'Category',
        'Status',
        'Venue',
        'Banner',
        'Registered',
        'Spots left',
        'Actions'
    ], rows.map(e => [
        e.id,
        e.name,
        e.category,
        e.status,
        e.venue,
        e.banner_url ? 'Added' : 'Missing',
        e.registered_count,
        e.spots_left,
        link('Manage', `#events/${e.id}`)
    ])), { limit: 100 });
}

async function eventDetail(root, staff, e, staffList = null) {
    const path = `${base}/${e.id}`;
    staffList ??= isSuper(staff) ? await api('/admin/staff') : [];
    heading(root, e.name, `${e.slug} · ${e.status}`);
    root.append(link('← Back to events', '#events'));
    // Event writes return AdminEventOut, so only fetch detail when no full response exists.
    const settings = el('div', { class: 'page-grid' });
    const registrationsRoot = el('div', { class: 'page-grid' });
    const resultsRoot = el('div', { class: 'page-grid' });
    root.append(settings, registrationsRoot, resultsRoot);

    async function refreshSettings(updated) {
        e = updated ?? await api(path);
        root.querySelector('h1').textContent = e.name;
        root.querySelector('h1 + p').textContent = `${e.slug} · ${e.status}`;
        renderSettings();
    }

    async function refreshEvent(updated) {
        await refreshSettings(updated);
        registrationsRoot.replaceChildren();
        resultsRoot.replaceChildren();
        await loadActivity();
    }

    async function loadActivity() {
        await Promise.all([
            registrations(registrationsRoot, staff, e),
            results(resultsRoot, staff, e, async published => {
                e = { ...e, results_published: published.results_published };
                renderSettings();
                // The registrations endpoint includes newly published positions.
                registrationsRoot.replaceChildren();
                await registrations(registrationsRoot, staff, e);
            })
        ]);
    }

    function renderSettings() {
        settings.replaceChildren();
        const edit = canEditEvent(staff);
        const banner = e.banner_url && fileLink(e.banner_url);
        const summary = {
            category: e.category,
            status: e.status,
            venue: e.venue,
            coordinator: e.coordinator_name,
            prize_pool: rupees(e.prize_pool),
            entry_type: e.is_team_event ? `Team of ${e.team_size_min} to ${e.team_size_max}` : 'Individual',
            max_entries: e.max_participants ?? 'Unlimited',
            registered: e.registered_count,
            description: e.description,
            rulebook: e.rulebook_url ? external('Open rulebook', e.rulebook_url) : null
        };
        settings.append(wide(section('Event details',
            banner ? el('img', { class: 'banner-preview', src: banner, alt: `Banner for ${e.name}` })
                : el('p', { class: 'muted' }, 'No banner yet. This event stays hidden on the website until one is uploaded.'),
            details(summary),
            edit ? actions(button(e.banner_url ? 'Edit details' : 'Add details and banner', () => {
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
                    await refreshEvent(e);
                    notice('Event updated.');
                }, { wide: true, setup: teamSync });
            }), isSuper(staff) ? button('Edit name, category, status', async () => {
                const existing = await api(`${base}?limit=200`);
                modal(`Edit ${e.name}`, basicFields(e, existing.map(x => x.category)), 'Save', async (d, close) => {
                    const updated = await api(path, { method: 'PATCH', body: changed(d, e) });
                    close();
                    await refreshEvent(updated);
                    notice('Event updated.');
                });
            }) : null) : null)));
        const assigned = e.coordinator_ids.map(id => staffList.find(s => s.id === id)?.username ?? `#${id}`);
        settings.append(section('Coordinators', el('p', {}, assigned.join(', ') || 'None'), isSuper(staff) ? actions(button('Edit coordinators', () => {
            const c = coordinatorField(staffList, e.coordinator_ids);
            modal('Edit coordinators', [c.node], 'Save coordinators', async (d, close) => {
                const updated = await api(`${path}/coordinators`, { method: 'PUT', body: { staff_ids: c.read() } });
                close();
                await refreshSettings(updated);
                notice('Coordinators updated.');
            });
        })) : null));
        let addMaterial = null;
        if (edit) {
            addMaterial = addButton('Upload file', () => {
                modal('Upload file', [
                    field('title', 'Title', { required: true, maxlength: 120 }),
                    field('kind', 'Kind', { options: ['MATERIAL', 'RULEBOOK'] }),
                    field('file', 'File', {
                        type: 'file',
                        required: true,
                        accept: '.pdf,.png,.jpg,.jpeg,.docx,.pptx,.xlsx,.txt'
                    })
                ], 'Upload material', async (d, close, f) => {
                    await api(`${path}/materials`, { method: 'POST', body: new FormData(f) });
                    close();
                    await refreshSettings();
                    notice('Material uploaded.');
                });
            });
        }
        settings.append(wide(section('Rulebook and files', addMaterial ? el('div', { class: 'toolbar' }, addMaterial) : null, table(['Title', 'Kind', 'File', 'Bytes', 'Uploaded', 'Actions'], e.materials.map(m => [
            m.title,
            m.kind,
            fileLink(m.url) ? external(m.original_name, fileLink(m.url)) : 'Unavailable',
            m.size,
            date(m.created_at),
            edit ? button('Delete', async () => {
                if (!confirmAction(`Delete ${m.title}?`))
                    return;
                await api(`${path}/materials/${m.id}`, { method: 'DELETE' });
                await refreshSettings();
                notice('Material deleted.');
            }, { danger: true }) : '—'
        ])))));
    }

    renderSettings();
    await loadActivity();
}