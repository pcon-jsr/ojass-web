// The /teams page: invites I received, teams I am in, and a form to create a team.
//   GET /me/invites, POST /me/invites/{team_id}/accept|decline
//   GET /me/teams, POST /teams
import { get, post } from '../api.js';
import { $, button, el, link } from '../format.js';
import { bind } from '../form.js';
import { requireSession } from '../session.js';

async function renderInvites() {
    const body = $('invites-body');
    const invites = await get('/me/invites').catch(() => []);
    $('invites').hidden = !invites.length;
    const act = (inv, action) => async () => {
        try { await post(`/me/invites/${inv.team_id}/${action}`); }
        catch (err) { alert(err.message); }
        await Promise.all([renderInvites(), renderTeams()]);
    };
    body.replaceChildren(...invites.map(inv => {
        const li = el('li', 'row');
        li.append(el('span', '', `${inv.team_name} (@${inv.team_username}) · invited by @${inv.invited_by}`),
            button('Accept', 'btn', act(inv, 'accept')), button('Decline', 'btn ghost', act(inv, 'decline')));
        return li;
    }));
}

async function renderTeams() {
    const body = $('teams-body');
    const teams = await get('/me/teams').catch(() => null);
    if (!teams) return body.replaceChildren(el('p', 'muted', 'Could not load your teams.'));
    if (!teams.length) return body.replaceChildren(el('p', 'muted', 'You are not in any team yet.'));
    const ul = el('ul', 'team-list');
    ul.append(...teams.map(t => {
        const li = el('li');
        const a = link('', `/team?id=${t.id}`, 'team-link');
        a.append(el('strong', '', t.name), el('span', 'muted', `@${t.team_username} · ${t.member_count} member${t.member_count === 1 ? '' : 's'}${t.is_leader ? ' · you lead' : ''}`));
        li.append(a);
        return li;
    }));
    body.replaceChildren(ul);
}

async function start() {
    const me = await get('/me');
    if (!me.paid) {
        $('team-create').replaceChildren(el('p', '', 'Activate your account first. Teams are for activated accounts.'), link('Go to my account', '/account', 'btn'));
    }
    else {
        const form = $('team-form');
        form.elements.team_username.addEventListener('input', e => { e.target.value = e.target.value.toLowerCase(); });
        bind(form, async ({ name, team_username }) => {
            const team = await post('/teams', { name: name.trim(), team_username });
            location.href = `/team?id=${team.id}`;
        });
    }
    await Promise.all([renderInvites(), renderTeams()]);
}

if (requireSession()) start();
