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
    dateInput,
    num,
    link,
    external,
    paginated,
} from '../ui.js';

const base = '/admin/events';

// full-width box in the event page grid
const wide = s => (s.classList.add('wide'), s);

function prizeEditor(prizes = []) {
    const rows = el('div', { class: 'prize-rows' });
    function add(p = {}) {
        const pos = field('position', 'Position', {
            type: 'number',
            min: 1,
            max: 100,
            required: true,
            value: p.position
        }), points = field('points', 'Points', {
            type: 'number',
            min: 0,
            max: 100000,
            required: true,
            value: p.points
        });
        const row = el('div', { class: 'fields prize-row' }, pos, points, button('Remove', () => row.remove()));
        rows.append(row);
    }
    for (const p of prizes)
        add(p);
    return {
        node: el('div', { class: 'prize-editor full-width' }, rows, button('Add prize', () => add())),
        read: () => Array.from(rows.children, r => ({
            position: Number(r.querySelector('[name=position]').value),
            points: Number(r.querySelector('[name=points]').value)
        }))
    };
}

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

function eventFields(event = {}, create = false) {
    const information = [
        ...(create ? [field('slug', 'Slug', {
            required: true,
            pattern: '[a-z0-9]+(-[a-z0-9]+)*',
            minlength: 3,
            maxlength: 80,
        })] : []),
        field('name', 'Name', {
            required: true,
            minlength: 2,
            maxlength: 120,
            value: event.name,
        }),
        field('category', 'Category', {
            options: categories,
            value: event.category || 'TECHNICAL',
        }),
        field('status', 'Status', {
            options: statuses,
            value: event.status || 'DRAFT',
        }),
        field('venue', 'Venue', {
            required: true,
            maxlength: 120,
            value: event.venue,
            fullWidth: true,
        }),
        field('description', 'Description', {
            type: 'textarea',
            maxlength: 20000,
            value: event.description,
        }),
        field('rulebook_url', 'External rulebook URL', {
            type: 'url',
            value: event.rulebook_url,
        }),
    ];

    const schedule = [
        ['start_at', 'Start date and time'],
        ['end_at', 'End date and time'],
        ['registration_deadline', 'Registration deadline (local time)'],
    ].map(([key, label]) => field(key, label, {
        type: 'datetime-local',
        required: true,
        value: dateInput(event[key]),
    }));

    const registration = [
        field('is_team_event', 'Entry type', {
            options: [['false', 'Individual'], ['true', 'Team']],
            value: String(event.is_team_event ?? false),
        }),
        field('max_participants', 'Maximum entries (blank = unlimited)', {
            type: 'number',
            min: 1,
            value: event.max_participants,
        }),
        field('team_size_min', 'Minimum team size', {
            type: 'number',
            min: 1,
            max: 50,
            value: event.team_size_min,
        }),
        field('team_size_max', 'Maximum team size', {
            type: 'number',
            min: 1,
            max: 50,
            value: event.team_size_max,
        }),
    ];

    return [
        formGroup('General information', information),
        formGroup('Schedule (local time)', schedule),
        formGroup('Registration and team settings', registration),
    ];
}

function eventBody(d, original = null) {
    const team = d.is_team_event === 'true';
    const result = {
        ...d,
        is_team_event: team,
        team_size_min: team ? num(d.team_size_min) : null,
        team_size_max: team ? num(d.team_size_max) : null,
        max_participants: num(d.max_participants),
        rulebook_url: d.rulebook_url || null
    };
    delete result.position;
    delete result.points;
    delete result.staff_ids;
    for (const k of ['start_at', 'end_at', 'registration_deadline'])
        result[k] = original && d[k] === dateInput(original[k]) ? original[k] : new Date(d[k]).toISOString();
    return result;
}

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

function eventForm(e, create, onSubmit, extra = []) {
    const f = form([...eventFields(e, create), ...extra], create ? 'Create event' : 'Save event', onSubmit);
    teamSync(f);
    return f;
}

function eventModal(title, e, create, onSubmit, extra = []) {
    modal(title, [...eventFields(e, create), ...extra], create ? 'Create event' : 'Save event', onSubmit, { wide: true, setup: teamSync });
}

// one card per person, so team members are clearly separated
function person(p, leader = false) {
    return el('div', { class: 'member' }, el('div', { class: 'member-head' }, el('strong', {}, p.name), leader ? el('span', { class: 'member-tag' }, 'Leader') : null), details({
        username: p.username,
        ojass_id: p.ojass_id,
        email: p.email,
        phone: p.phone,
        gender: p.gender,
        college: p.college,
        is_nitjsr: p.is_nitjsr
    }));
}

function roster(r) {
    if (r.team)
        return el('details', { open: true }, el('summary', {}, `${r.team.name} (${r.team.team_username})`), el('div', { class: 'members' }, r.team.members.map(m => person(m, m.username === r.team.leader_username))));
    return r.candidate ? el('details', {}, el('summary', {}, `${r.candidate.name} (${r.candidate.ojass_id ?? r.candidate.username})`), person(r.candidate)) : '—';
}

async function registrations(root, staff, e) {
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
            roster(r),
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
    async function check(body) {
        const res = await api(`${path}/check-in`, { method: 'POST', body });
        last.replaceChildren(details({
            registration_id: res.registration_id,
            checked_in: res.checked_in,
            already_checked_in: res.already_checked_in
        }), roster({ candidate: res.scanned, team: res.team }));
        await load();
        notice(res.already_checked_in ? 'Already checked in.' : 'Checked in successfully.');
    }
    if (writable)
        root.append(section('Check in', form([
            field('ojass_id', 'OJASS ID (type or use keyboard scanner)', {
                required: true,
                minlength: 3,
                maxlength: 16
            })
        ], 'Check in', async (d, f) => {
            await check(d);
            f.reset();
            f.elements.ojass_id.focus();
        }), last));
    root.append(wide(section('Registrations', form([field('status', 'Status', { options: [['', 'All'], ...regStatuses] })], 'Filter', async (d) => {
        status = d.status;
        await load();
    }, { variant: 'filter' }), actions(button('Refresh', load), button('Export CSV', () => download(`${path}/registrations.csv` + query({ status }), `${e.slug}-registrations.csv`))), content)));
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
                r.position,
                r.points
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
            if (!confirmAction('Publish saved positions and update points? Results will be public.'))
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
            'Published position',
            'Saved draft points'
        ], rows), editable ? actions(save, publish) : null);
    }
    root.append(wide(section('Results', el('p', { class: 'muted' }, 'Blank position clears it. Equal positions are allowed. Save draft changes before publishing.'), button('Refresh results', load), container)));
    await load();
}

export async function events(root, staff, id) {
    if (!id) {
        heading(root, 'Events');
        if (isSuper(staff)) {
            const add = addButton('Create event', async () => {
                const staffList = await api('/admin/staff'), coordinators = coordinatorField(staffList), prizes = prizeEditor();
                eventModal('Create event', {}, true, async (d, close) => {
                    const created = await api(base, {
                        method: 'POST',
                        body: {
                            ...eventBody(d),
                            prizes: prizes.read(),
                            coordinator_ids: coordinators.read()
                        }
                    });
                    close();
                    if (!root.isConnected) return;
                    history.pushState(null, '', `#events/${created.id}`);
                    root.replaceChildren();
                    await eventDetail(root, staff, created, staffList);
                    notice('Event created.');
                }, [formGroup('Prize positions', [prizes.node]), formGroup('Coordinators', [coordinators.node])]);
            });
            root.append(el('div', { class: 'toolbar' }, add));
        }
        await paginated(root, [], p => api(base + query(p)), rows => table([
            'ID',
            'Name',
            'Category',
            'Status',
            'Venue',
            'Start',
            'Registered',
            'Spots left',
            'Actions'
        ], rows.map(e => [
            e.id,
            e.name,
            e.category,
            e.status,
            e.venue,
            date(e.start_at),
            e.registered_count,
            e.spots_left,
            link('Manage', `#events/${e.id}`)
        ])), { limit: 100 });
        return;
    }
    if (id === 'new') {
        if (!isSuper(staff))
            throw Error('Only superadmins can create events.');
        heading(root, 'Create event');
        root.append(link('← Back to events', '#events'));
        const staffList = await api('/admin/staff'), coordinators = coordinatorField(staffList), prizes = prizeEditor();
        root.append(section('Event information', eventForm({}, true, async (d) => {
            const created = await api(base, {
                method: 'POST',
                body: {
                    ...eventBody(d),
                    prizes: prizes.read(),
                    coordinator_ids: coordinators.read()
                }
            });
            if (!root.isConnected) return;
            history.pushState(null, '', `#events/${created.id}`);
            root.replaceChildren();
            await eventDetail(root, staff, created, staffList);
            notice('Event created.');
        }, [formGroup('Prize positions', [prizes.node]), formGroup('Coordinators', [coordinators.node])])));
        return;
    }
    const path = `${base}/${id}`;
    const e = await api(path);
    await eventDetail(root, staff, e);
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
        const summary = { ...e };
        delete summary.materials;
        delete summary.prizes;
        delete summary.coordinator_ids;
        for (const k of ['start_at', 'end_at', 'registration_deadline'])
            summary[k] = date(summary[k]);
        summary.rulebook_url = e.rulebook_url ? external('Open rulebook', e.rulebook_url) : null;
        settings.append(wide(section('Event details', details(summary), edit ? actions(button('Edit event', () => {
            eventModal(`Edit ${e.name}`, e, false, async (d, close) => {
                const updated = await api(path, {
                    method: 'PATCH',
                    body: Object.fromEntries(Object.entries(eventBody(d, e)).filter(([key, value]) => value !== e[key]))
                });
                close();
                await refreshEvent(updated);
                notice('Event updated.');
            });
        })) : null)));
        settings.append(section('Prizes', table(['Position', 'Points'], e.prizes.map(p => [p.position, p.points])), edit && !e.results_published ? actions(button('Edit prizes', () => {
            const prize = prizeEditor(e.prizes);
            modal('Edit prizes', [prize.node], 'Save prizes', async (d, close) => {
                const updated = await api(`${path}/prizes`, { method: 'PUT', body: { prizes: prize.read() } });
                close();
                await refreshEvent(updated);
                notice('Prizes updated.');
            });
        })) : null, e.results_published ? el('p', { class: 'muted' }, 'Prizes are locked after publication.') : null));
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
            addMaterial = addButton('Upload material', () => {
                modal('Upload material', [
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
        settings.append(wide(section('Materials', addMaterial ? el('div', { class: 'toolbar' }, addMaterial) : null, table(['Title', 'Kind', 'File', 'Bytes', 'Uploaded', 'Actions'], e.materials.map(m => [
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