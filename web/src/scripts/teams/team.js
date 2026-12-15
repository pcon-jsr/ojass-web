// One team: /team?id=<id>. Leaders manage it, members can leave.
//   GET/PATCH/DELETE /teams/{id}      POST /teams/{id}/invites
//   DELETE /teams/{id}/members/{username}      DELETE /teams/{id}/membership
//   GET /teams/{id}/eligibility       POST/DELETE /teams/{id}/events/{event_id}/registration
import { del, get, patch, post } from '../api.js';
import { $, button, el, link } from '../format.js';
import { show } from '../form.js';
import { requireSession } from '../session.js';

const id = new URLSearchParams(location.search).get('id');
const root = $('team');

function section(title, ...children) {
    const s = el('section', 'team-block');
    s.append(el('h2', '', title), ...children);
    return s;
}

// a button that calls the API, shows errors under itself and then redraws the page
function action(text, className, fn, ask) {
    const out = el('p', 'form-status');
    out.hidden = true;
    const b = button(text, className, async () => {
        if (ask && !confirm(ask)) return;
        b.disabled = true;
        try { await fn(); await load(); }
        catch (err) { show(out, err.message, 'bad'); b.disabled = false; }
    });
    const wrap = el('span', 'action');
    wrap.append(b, out);
    return wrap;
}

function form(fields, submitText, onSubmit) {
    const f = el('form', 'inline-form');
    for (const [name, placeholder, pattern] of fields) {
        const input = el('input');
        Object.assign(input, { name, placeholder, required: true, autocomplete: 'off' });
        if (pattern) input.pattern = pattern;
        f.append(input);
    }
    const out = el('p', 'form-status');
    out.hidden = true;
    const submit = el('button', 'btn', submitText);
    submit.type = 'submit';
    f.append(submit, out);
    f.addEventListener('submit', async e => {
        e.preventDefault();
        submit.disabled = true;
        try { await onSubmit(Object.fromEntries(new FormData(f))); await load(); }
        catch (err) { show(out, err.message, 'bad'); submit.disabled = false; }
    });
    return f;
}

function members(t) {
    const ul = el('ul', 'rows');
    for (const m of t.members) {
        const li = el('li', 'row');
        li.append(el('span', '', `${m.name} (@${m.username})${m.is_leader ? ' · leader' : ''}`));
        if (t.is_leader && !m.is_leader) li.append(action('Remove', 'btn ghost', () => del(`/teams/${t.id}/members/${m.username}`), `Remove ${m.name} from the team?`));
        ul.append(li);
    }
    for (const p of t.pending_invites) ul.append(el('li', 'row muted', `Invited: ${p.name} (@${p.username})`));
    return ul;
}

async function events(t) {
    const list = await get(`/teams/${t.id}/eligibility`).catch(() => []);
    if (!list.length) return el('p', 'muted', 'No team events are open for registration right now.');
    const ul = el('ul', 'rows');
    for (const x of list) {
        const li = el('li', 'row column');
        li.append(link(x.event.name, `/events/${encodeURIComponent(x.event.slug)}`, 'reg-name'));
        if (x.registered) {
            li.append(el('span', 'chip ok', 'Registered'));
            if (t.is_leader) li.append(action('Withdraw team', 'btn ghost', () => del(`/teams/${t.id}/events/${x.event.id}/registration`), `Withdraw ${t.name} from ${x.event.name}?`));
        }
        else if (!t.is_leader) li.append(el('span', 'muted', 'Only the leader can register the team.'));
        else if (x.eligible) li.append(action('Register team', 'btn', () => post(`/teams/${t.id}/events/${x.event.id}/registration`)));
        else li.append(el('span', 'muted', `Not eligible: ${x.reasons.join('; ')}`));
        ul.append(li);
    }
    return ul;
}

async function load() {
    let t;
    try { t = await get(`/teams/${id}`); }
    catch (err) {
        return root.replaceChildren(el('p', 'muted', err.status === 404 ? 'Team not found.' : 'Could not load this team.'), link('← My teams', '/teams', 'event-back'));
    }
    document.title = `${t.name} | OJASS '27`;
    const parts = [link('← My teams', '/teams', 'event-back'), el('h1', '', t.name), el('p', 'muted', `@${t.team_username} · led by @${t.leader_username}`)];
    if (t.status === 'DISBANDED') return root.replaceChildren(...parts, el('p', '', 'This team has been disbanded.'));

    parts.push(section('Members', members(t)));
    if (t.is_leader) {
        parts.push(section('Invite someone', form([['username', 'their username', '[a-z0-9_]{3,30}']], 'Send invite', d => post(`/teams/${t.id}/invites`, { username: d.username.trim().toLowerCase() }))));
    }
    parts.push(section('Team events', await events(t)));
    if (t.events.length) {
        const ul = el('ul', 'rows');
        for (const e of t.events) {
            const li = el('li', 'row');
            li.append(link(e.event_name, `/events/${encodeURIComponent(e.event_slug)}`, 'reg-name'), el('span', 'muted', e.status === 'ACTIVE' ? (e.position ? `Position ${e.position}` : 'Registered') : e.status));
            if (e.status === 'ACTIVE' && !e.roster_in_sync) li.append(el('span', 'chip warn', 'Members changed: withdraw and register again'));
            ul.append(li);
        }
        parts.push(section('Entries', ul));
    }
    if (t.is_leader) {
        parts.push(section('Manage', form([['name', 'new team name']], 'Rename', d => patch(`/teams/${t.id}`, { name: d.name.trim() })),
            action('Disband team', 'btn danger', () => del(`/teams/${t.id}`).then(() => { location.href = '/teams'; }), `Disband ${t.name}? This cannot be undone.`)));
    }
    else parts.push(section('Leave', action('Leave team', 'btn danger', () => del(`/teams/${t.id}/membership`).then(() => { location.href = '/teams'; }), `Leave ${t.name}?`)));
    root.replaceChildren(...parts);
}

if (requireSession()) {
    if (!id) root.replaceChildren(el('p', 'muted', 'No team selected.'), link('← My teams', '/teams', 'event-back'));
    else load();
}
