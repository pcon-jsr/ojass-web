// The registration box on an event page.
//   solo event: POST/DELETE /events/{id}/registration
//   team event: the leader picks a team: POST /teams/{team_id}/events/{id}/registration
// "Registered" is read from GET /me/registrations. Activation (paid) comes from GET /me.
import { del, get, post } from './api.js';
import { button, el, link } from './format.js';
import { show } from './form.js';
import { session } from './session.js';

export async function registerBox(e) {
    const box = el('div', 'event-cta');
    const out = el('p', 'form-status');
    out.hidden = true;
    const here = encodeURIComponent(location.pathname);

    if (!session()) {
        box.append(link('Log in to register', `/login?next=${here}`, 'btn'));
        return box;
    }
    if (e.status !== 'OPEN') return box;

    let me, regs, teams = [];
    try {
        [me, regs] = await Promise.all([get('/me'), get('/me/registrations')]);
        if (e.is_team_event) teams = (await get('/me/teams')).filter(t => t.is_leader);
    }
    catch { return box; }

    if (!me.paid) {
        box.append(el('p', '', 'Activate your account to register for events.'), link('Activate my account', '/account', 'btn'));
        return box;
    }

    const mine = regs.find(r => r.event.id === e.id);
    const done = text => { box.replaceChildren(el('p', 'form-status ok', text), link('See my registrations', '/account', 'btn ghost')); };
    const run = (fn, msg) => async () => {
        try { await fn(); done(msg); }
        catch (err) { show(out, err.message, 'bad'); }
    };

    if (mine) {
        const label = mine.team ? `You are registered with team ${mine.team.name}.` : 'You are registered for this event.';
        box.append(el('p', 'form-status ok', label));
        if (!mine.position) {
            const path = mine.team ? `/teams/${mine.team.id}/events/${e.id}/registration` : `/events/${e.id}/registration`;
            box.append(button('Withdraw', 'btn ghost', async () => {
                if (!confirm('Withdraw from this event?')) return;
                try { await del(path); location.reload(); } catch (err) { show(out, err.message, 'bad'); }
            }));
        }
    }
    else if (!e.is_team_event) {
        box.append(button('Register', 'btn', run(() => post(`/events/${e.id}/registration`), 'You are registered. See you there!')));
    }
    else if (!teams.length) {
        box.append(el('p', '', `This is a team event (${e.team_size_min}–${e.team_size_max} members). Create a team and register it as the leader.`), link('Create a team', '/teams', 'btn'));
    }
    else {
        const select = el('select', 'team-select');
        select.setAttribute('aria-label', 'Choose a team');
        select.append(...teams.map(t => Object.assign(el('option', '', t.name), { value: t.id })));
        box.append(el('p', '', 'Register one of your teams:'), select,
            button('Register team', 'btn', run(() => post(`/teams/${select.value}/events/${e.id}/registration`), 'Your team is registered. See you there!')));
    }
    box.append(out);
    return box;
}
