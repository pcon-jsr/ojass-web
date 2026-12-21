import { del, get, post } from './api.js';
import { button, el, h, link } from './format.js';
import { show } from './form.js';
import { session } from './session.js';
import { confirmDialog } from './ui/toast.js';

// heading + children, as one card
function card(title, ...children) {
    const heading = el('h2', 'event-reg-title', title);
    heading.id = 'event-reg-title';
    return h('section', 'event-reg', heading, ...children);
}
const text = msg => el('p', 'event-reg-text', msg);
const row = (...items) => h('div', 'event-reg-row', ...items);

export async function registerBox(e) {
    const box = el('div', 'event-cta');
    const out = el('p', 'form-status');
    out.hidden = true;
    const here = encodeURIComponent(location.pathname);

    if (!session()) {
        box.append(card('Register', text('Log in to register for this event.'), row(link('Log in to register', `/login?next=${here}`, 'btn'))));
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
        box.append(card('Activate your account', text('Activate your account to register for events.'), row(link('Activate my account', '/account', 'btn'))));
        return box;
    }

    const mine = regs.find(r => r.event.id === e.id);
    const done = msg => box.replaceChildren(card("You're registered", text(msg), row(link('See my registrations', '/account', 'btn ghost'))));
    const run = (fn, msg) => async () => {
        try { await fn(); done(msg); }
        catch (err) { show(out, err.message, 'bad'); }
    };

    if (mine) {
        const label = mine.team ? `You are registered with team ${mine.team.name}.` : 'You are registered for this event.';
        const actions = [link('See my registrations', '/account', 'btn ghost')];
        if (!mine.position) {
            const path = mine.team ? `/teams/${mine.team.id}/events/${e.id}/registration` : `/events/${e.id}/registration`;
            actions.unshift(button('Withdraw', 'btn ghost', async () => {
                if (!await confirmDialog({ title: 'Withdraw?', message: 'Withdraw from this event?', confirmLabel: 'Withdraw', danger: true })) return;
                try { await del(path); location.reload(); } catch (err) { show(out, err.message, 'bad'); }
            }));
        }
        box.append(card("You're registered", text(label), row(...actions), out));
    }
    else if (!e.is_team_event) {
        box.append(card('Register for this event',
            text('This is a solo event. Register yourself with one click.'),
            row(button('Register', 'btn', run(() => post(`/events/${e.id}/registration`), 'You are registered. See you there!'))), out));
    }
    else if (!teams.length) {
        box.append(card('Register your team',
            text(`This is a team event (${e.team_size_min}–${e.team_size_max} members). Create a team and register it as the leader.`),
            row(link('Create a team', '/teams', 'btn'))));
    }
    else {
        const select = el('select', 'team-select');
        select.setAttribute('aria-labelledby', 'event-reg-title');
        select.append(...teams.map(t => Object.assign(el('option', '', t.name), { value: t.id })));
        const go = button('Register team', 'btn', run(() => post(`/teams/${select.value}/events/${e.id}/registration`), 'Your team is registered. See you there!'));
        box.append(card('Register one of your teams',
            row(select, go),
            text(`Teams of ${e.team_size_min}–${e.team_size_max} members. Only teams you lead are listed.`), out));
    }
    return box;
}