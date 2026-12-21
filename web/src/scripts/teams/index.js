import { del, get, patch, post } from '../api.js';
import { $, button, el, h, initials, link } from '../format.js';
import { requireSession } from '../session.js';
import { initTabs, tabButton } from '../ui/tabs.js';
import { confirmDialog, toast } from '../ui/toast.js';

let me;
let teams = [];
let activeId = Number(new URLSearchParams(location.search).get('team')) || null;
let activeTab = new URLSearchParams(location.search).get('tab') || 'entries';
let loadToken = 0;
let shownTeam = null;       // which team the page currently shows (to avoid a skeleton flash when it only refreshes)

const tag = (text, extra = '') => el('span', `ed-tag ${extra}`.trim(), text);

// a button that runs an API call, tells the person if it failed, and is locked meanwhile
function action(label, className, fn) {
    return button(label, className, async e => {
        const b = e.currentTarget;
        b.disabled = true;
        try { await fn(); }
        catch (err) { toast.error(err.message); }
        b.disabled = false;
    });
}

function syncUrl() {
    const q = new URLSearchParams();
    if (activeId) q.set('team', activeId);
    if (activeId && activeTab !== 'entries') q.set('tab', activeTab);
    const url = q.toString() ? `/teams?${q}` : '/teams';
    if (location.pathname + location.search !== url) history.replaceState(null, '', url);
}

/* ---------------- team dropdown (only with two or more teams) ---------------- */

function renderSwitcher() {
    const dropdown = $('tm-select');
    dropdown.replaceChildren(...teams.map(t => {
        const o = el('option', '', t.team_username ? `${t.name} (@${t.team_username})` : t.name);
        o.value = String(t.id);
        return o;
    }));
    if (activeId) dropdown.value = String(activeId);
    $('tm-switcher').hidden = teams.length < 2;
    $('tm-bar').hidden = $('tm-switcher').hidden && $('tm-create-toggle').hidden && !document.getElementById('tm-activate');
}

async function refreshTeams() {
    teams = await get('/me/teams').catch(() => teams);
    if (!teams.some(t => t.id === activeId)) activeId = teams[0]?.id ?? null;
    syncUrl();
    renderSwitcher();
}

async function select(id) {
    if (id !== activeId) activeTab = 'entries';
    activeId = id;
    syncUrl();
    renderSwitcher();
    await loadTeam();
}

/* ---------------- invitations I received ---------------- */

async function loadInvites() {
    const invites = await get('/me/invites').catch(() => []);
    $('tm-invites').hidden = !invites.length;
    $('tm-invites-count').textContent = `${invites.length} pending`;

    $('tm-invites-list').replaceChildren(...invites.map(inv => {
        const side = h('div', 'ed-row-side',
            action('Accept', 'ed-btn', async () => {
                await post(`/me/invites/${inv.team_id}/accept`);
                toast.success(`You joined ${inv.team_name}.`);
                await loadInvites();
                await refreshTeams();
                await select(inv.team_id);
            }),
            action('Decline', 'ed-btn ed-btn--line', async () => {
                await post(`/me/invites/${inv.team_id}/decline`);
                toast.info(`Declined the invitation to ${inv.team_name}.`);
                await loadInvites();
            }));
        return h('li', '', h('div', 'ed-row',
            h('div', 'ed-row-main',
                h('span', 'ed-row-title', inv.team_name),
                h('p', 'ed-row-meta', `@${inv.team_username} · invited by @${inv.invited_by}`)),
            side));
    }));
}

/* ---------------- the chosen team ---------------- */

function renderEmpty() {
    shownTeam = null;
    const box = h('div', 'tm-main-empty', h('h1', '', 'My teams'));
    if (!me.paid) {
        box.append(el('p', '', 'Activate your account first. Teams are for activated accounts.'), link('Go to my account', '/account', 'ed-btn'));
    }
    else {
        box.append(el('p', '', 'You are not in any team yet.'),
            button('Create your first team', 'ed-btn', () => toggleCreate(true)));
    }
    $('tm-main').replaceChildren(box);
}

async function loadTeam() {
    if (!activeId) return renderEmpty();
    const token = ++loadToken;
    const main = $('tm-main');
    if (shownTeam !== activeId) {
        main.replaceChildren(h('div', '', el('div', 'ed-skeleton'), el('div', 'ed-skeleton')));
    }
    let t;
    try { t = await get(`/teams/${activeId}`); }
    catch (err) {
        if (token !== loadToken) return;
        if (err.status === 404) {          // left, removed, or gone: show another team
            toast.info('That team is no longer available.');
            await refreshTeams();
            return loadTeam();
        }
        toast.error('Could not load this team.');
        return main.replaceChildren(el('p', 'ed-note', 'Could not load this team.'));
    }
    if (token !== loadToken) return;       // the person already switched to another team
    shownTeam = t.id;
    renderTeam(t);
}

// after something changed the team itself (members, name): redraw the page and the tabs
async function reload() {
    await refreshTeams();
    await loadTeam();
}

function renderTeam(t) {
    document.title = `${t.name} | OJASS '27`;
    const head = [
        h('h1', 'tm-title', t.name),
    ];
    if (t.status === 'DISBANDED') {
        return $('tm-main').replaceChildren(...head, el('p', 'ed-note', 'This team has been disbanded.'));
    }

    const active = t.events.filter(e => e.status === 'ACTIVE').length;
    const tabs = [{ key: 'entries', label: `Entries (${t.events.length})`, badge: `${active} active` }];
    if (t.is_leader) tabs.push({ key: 'invite', label: 'Invite Someone' }, { key: 'manage', label: 'Manage Team' });
    else tabs.push({ key: 'manage', label: 'Leave Team' });
    if (!tabs.some(x => x.key === activeTab)) activeTab = 'entries';

    const list = h('div', 'ed-tabs', tabs.map(x => tabButton({ ...x, prefix: 'tm-' })));
    list.setAttribute('role', 'tablist');
    list.setAttribute('aria-label', `${t.name} sections`);

    const panel = h('div', 'ed-col');
    panel.setAttribute('role', 'tabpanel');
    initTabs(list, activeTab, key => {
        activeTab = key;
        panel.setAttribute('aria-labelledby', `tm-tab-${key}`);
        panel.replaceChildren(key === 'invite' ? inviteCard(t)
            : key === 'manage' ? (t.is_leader ? manageCard(t) : leaveCard(t))
                : entriesCard(t));
        syncUrl();
    });

    $('tm-main').replaceChildren(...head, list, h('div', 'ed-grid', panel, h('div', 'ed-col', membersCard(t))));
}

function cardHead(title, side) {
    return h('div', 'ed-card-head', el('h2', '', title), side && el('span', 'ed-note', side));
}

function entryMeta(e) {      // shown when the API sends the venue and team size with each entry
    const size = e.team_size_min == null ? '' : e.team_size_min === e.team_size_max
        ? `Team of ${e.team_size_min}` : `Team of ${e.team_size_min}–${e.team_size_max}`;
    return [e.venue, size].filter(Boolean).join(' • ');
}

function entriesCard(t) {
    const total = t.events.length;
    const active = t.events.filter(e => e.status === 'ACTIVE').length;
    const ul = el('ul', 'ed-rows');
    if (!total) {
        ul.append(h('li', '', h('div', 'tm-entries-empty',
            h('p', 'ed-note', t.is_leader
                ? 'This team has not registered for any event yet. Open an event and register the team from there.'
                : 'This team has not registered for any event yet.'),
            link('Browse team events', '/events', 'ed-btn ed-btn--ghost'))));
    }
    for (const e of t.events) {
        const state = e.status === 'ACTIVE' ? (e.position ? `Position ${e.position}` : 'Registered') : e.status.charAt(0) + e.status.slice(1).toLowerCase();
        const side = h('div', 'ed-row-side',
            tag(state, e.status === 'ACTIVE' ? (e.position ? 'ed-tag--yellow' : '') : 'ed-tag--warn'),
            t.is_leader && e.status === 'ACTIVE' && !e.position &&
            action('Withdraw team', 'ed-btn ed-btn--line', async () => {
                const ok = await confirmDialog({ title: 'Withdraw team?', message: `Withdraw ${t.name} from ${e.event_name}?`, confirmLabel: 'Withdraw', danger: true });
                if (!ok) return;
                await del(`/teams/${t.id}/events/${e.event_id}/registration`);
                toast.success(`Withdrew ${t.name} from ${e.event_name}.`);
                await loadTeam();
            }));
        const meta = entryMeta(e);
        ul.append(h('li', '', h('div', 'ed-row',
            h('div', 'ed-row-main', link(e.event_name, `/events/${encodeURIComponent(e.event_slug)}`, 'ed-row-title'),
                meta && h('p', 'ed-row-meta', meta),
                e.status === 'ACTIVE' && !e.roster_in_sync && h('p', 'ed-why', 'Members changed: withdraw and register again')),
            side)));
    }

    // a long list scrolls inside the card; the bar above and the note below say how much is in view
    const scroll = h('div', 'tm-scroll', ul);
    scroll.tabIndex = 0;
    scroll.setAttribute('role', 'region');
    scroll.setAttribute('aria-label', 'Team entries');
    const hintText = el('span');
    const chev = el('span', 'tm-chev');
    const hint = h('div', 'tm-hint', hintText, chev);
    const foot = el('p', 'tm-foot', `Scroll to view all ${total} registered events`);
    const update = () => {
        const overflow = scroll.scrollHeight - scroll.clientHeight > 1;
        hint.hidden = foot.hidden = !overflow;
        if (!overflow) return;
        const bottom = scroll.scrollTop + scroll.clientHeight + 2;
        const seen = [...ul.children].filter(li => li.offsetTop + li.offsetHeight <= bottom).length;
        const more = seen < total;
        hintText.textContent = `Showing ${seen} of ${total} entries${more ? ' • Scroll to view more' : ''}`;
        chev.hidden = !more;
    };
    scroll.addEventListener('scroll', update, { passive: true });
    new ResizeObserver(update).observe(scroll);

    return h('section', 'ed-card tm-entries',
        h('div', 'ed-band', el('h2', '', 'Entries'), el('span', 'count', `${active} active`)), hint, scroll, foot);
}

function membersCard(t) {
    const ul = el('ul', 'ed-rows');
    for (const m of t.members) {
        const side = h('div', 'tm-member-side',
            m.is_leader ? tag('Leader', 'ed-tag--yellow')
                : t.is_leader && action('Remove', 'ed-linkbtn', async () => {
                const ok = await confirmDialog({ title: 'Remove member?', message: `Remove ${m.name} (@${m.username}) from ${t.name}?`, confirmLabel: 'Remove', danger: true });
                if (!ok) return;
                await del(`/teams/${t.id}/members/${m.username}`);
                toast.success(`Removed @${m.username} from ${t.name}.`);
                await loadTeam();
            }));
        ul.append(h('li', '', h('div', 'tm-member',
            h('div', 'tm-member-who', h('div', 'ed-avatar', initials(m.name)),
                h('div', '', h('p', 'tm-member-name', m.name), h('p', 'tm-member-handle', `@${m.username}`))),
            side)));
    }
    for (const p of t.pending_invites) {      // only the leader gets these from the API
        const side = h('div', 'tm-member-side', tag('Invited', 'ed-tag--yellow'),
            action('Withdraw', 'ed-linkbtn', async () => {
                await del(`/teams/${t.id}/members/${p.username}`);
                toast.success(`Withdrew the invitation to @${p.username}.`);
                await loadTeam();
            }));
        ul.append(h('li', '', h('div', 'tm-member tm-member--pending',
            h('div', 'tm-member-who', h('div', 'ed-avatar', initials(p.name)),
                h('div', '', h('p', 'tm-member-name', p.name), h('p', 'tm-member-handle', `@${p.username}`))),
            side)));
    }
    const n = t.members.length;
    return h('section', 'ed-card ed-card--tint ed-pad tm-card-body', cardHead('Members', `${n} ${n === 1 ? 'member' : 'members'}`), ul);
}

function inviteCard(t) {
    const input = el('input', 'ed-input');
    Object.assign(input, { type: 'text', name: 'username', required: true, placeholder: 'their username', autocomplete: 'off', pattern: '[a-z0-9_]{3,30}', title: '3 to 30 letters, numbers or _' });
    input.setAttribute('aria-label', 'Username to invite');
    input.setAttribute('autocapitalize', 'none');
    input.addEventListener('input', () => { input.value = input.value.replace(/^@/, '').toLowerCase(); });
    const send = el('button', 'ed-btn', 'Send invite');
    send.type = 'submit';
    const form = h('form', 'ed-inline', input, send);
    form.addEventListener('submit', async e => {
        e.preventDefault();
        if (!form.reportValidity()) return;
        const username = input.value.trim().toLowerCase();
        send.disabled = true;
        try {
            await post(`/teams/${t.id}/invites`, { username });
            toast.success(`Invitation sent to @${username}.`);
            await loadTeam();
        }
        catch (err) { toast.error(err.message); send.disabled = false; }
    });
    return h('section', 'ed-card ed-pad', h('h2', 'tm-card-title', 'Invite someone'), form);
}

function manageCard(t) {
    const input = el('input', 'ed-input ed-input--white');
    Object.assign(input, { type: 'text', name: 'name', required: true, minLength: 2, maxLength: 80, placeholder: 'new team name', autocomplete: 'off' });
    input.setAttribute('aria-label', 'New team name');
    const rename = el('button', 'ed-btn ed-btn--line', 'Rename');
    rename.type = 'submit';
    const form = h('form', 'ed-inline', input, rename);
    form.addEventListener('submit', async e => {
        e.preventDefault();
        const name = input.value.trim();
        if (name.length < 2) return toast.error('Enter a new team name (at least 2 letters).');
        rename.disabled = true;
        try {
            await patch(`/teams/${t.id}`, { name });
            toast.success(`Team renamed to ${name}.`);
            await reload();
        }
        catch (err) { toast.error(err.message); rename.disabled = false; }
    });

    const disband = action('Disband team', 'ed-btn ed-btn--danger', async () => {
        const ok = await confirmDialog({ title: 'Disband team?', message: `Disband ${t.name}? This cannot be undone.`, confirmLabel: 'Disband', danger: true });
        if (!ok) return;
        await del(`/teams/${t.id}`);
        toast.success(`${t.name} was disbanded.`);
        await reload();
    });
    return h('section', 'ed-card ed-card--dashed ed-pad', h('h2', 'tm-card-title', 'Manage team'), form,
        h('div', 'tm-danger-row', h('span', '', 'Withdraw the team from its events before disbanding.'), disband));
}

function leaveCard(t) {
    return h('section', 'ed-card ed-card--dashed ed-pad',
        h('h2', 'tm-card-title tm-card-title--sm', 'Leave team'),
        h('p', 'ed-note', 'You can leave any time. The leader can invite you again.'),
        h('div', 'tm-manage-note', action('Leave team', 'ed-btn ed-btn--danger', async () => {
            const ok = await confirmDialog({ title: 'Leave team?', message: `Leave ${t.name}?`, confirmLabel: 'Leave', danger: true });
            if (!ok) return;
            await del(`/teams/${t.id}/membership`);
            toast.success(`You left ${t.name}.`);
            await reload();
        })));
}

/* ---------------- create a team ---------------- */

function toggleCreate(open) {
    const form = $('tm-create');
    const show = open ?? form.hidden;
    form.hidden = !show;
    $('tm-create-toggle').setAttribute('aria-expanded', String(show));
    if (show) { form.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); $('tm-new-name').focus({ preventScroll: true }); }
}

function setupCreate() {
    const toggle = $('tm-create-toggle');
    if (!me.paid) {
        const a = link('Activate your account to create teams', '/account', 'ed-btn ed-btn--ghost');
        a.id = 'tm-activate';
        toggle.after(a);
        return;
    }
    toggle.hidden = false;
    toggle.addEventListener('click', () => toggleCreate());
    $('tm-create-cancel').addEventListener('click', () => toggleCreate(false));
    const handle = $('tm-new-handle');
    handle.addEventListener('input', () => { handle.value = handle.value.replace(/^@/, '').toLowerCase(); });

    const form = $('tm-create');
    form.addEventListener('submit', async e => {
        e.preventDefault();
        if (!form.reportValidity()) return;
        const submit = form.querySelector('button[type="submit"]');
        submit.disabled = true;
        try {
            const t = await post('/teams', { name: $('tm-new-name').value.trim(), team_username: handle.value });
            toast.success(`Created team ${t.name}.`);
            form.reset();
            toggleCreate(false);
            await refreshTeams();
            await select(t.id);
        }
        catch (err) { toast.error(err.message); }
        submit.disabled = false;
    });
}

/* ---------------- start ---------------- */

async function start() {
    try { me = await get('/me'); }
    catch {
        toast.error('Could not load your teams. Please try again later.');
        return $('tm-main').replaceChildren(el('p', 'ed-note', 'Could not load your teams.'));
    }
    $('tm-select').addEventListener('change', e => select(Number(e.target.value)));
    setupCreate();
    await Promise.all([loadInvites(), refreshTeams()]);
    await loadTeam();
}

if (requireSession()) start();