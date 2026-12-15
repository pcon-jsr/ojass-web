// My event entries: GET /me/registrations. Withdrawing uses the solo or the team endpoint.
import { del, get } from '../api.js';
import { $, button, chips, el, link, teamSize } from '../format.js';
import { show } from '../form.js';

function row(r, reload) {
    const li = el('li', 'reg');
    const top = el('div', 'reg-top');
    const name = link(r.event.name, `/events/${encodeURIComponent(r.event.slug)}`, 'reg-name');
    top.append(name, chips(r.event));

    const meta = [r.event.venue, teamSize(r.event)].filter(Boolean);
    if (r.team) meta.push(`as team ${r.team.name}`);
    if (r.position) meta.push(`Position ${r.position}`);
    if (r.checked_in) meta.push('Checked in');
    if (r.status === 'DISQUALIFIED') meta.push('Disqualified');

    const out = el('p', 'form-status');
    out.hidden = true;
    li.append(top, el('p', 'muted', meta.join(' · ')));

    if (r.status === 'ACTIVE' && !r.position) {
        const path = r.team ? `/teams/${r.team.id}/events/${r.event.id}/registration` : `/events/${r.event.id}/registration`;
        li.append(button('Withdraw', 'btn ghost', async () => {
            if (!confirm(`Withdraw from ${r.event.name}?`)) return;
            try { await del(path); await reload(); }
            catch (err) { show(out, err.message, 'bad'); }
        }));
    }
    li.append(out);
    return li;
}

export async function renderRegistrations(me) {
    const body = $('registrations-body');
    if (!me.paid) {
        body.replaceChildren(el('p', 'muted', 'Activate your account to register for events.'));
        return;
    }
    const reload = async () => {
        let regs;
        try { regs = await get('/me/registrations'); }
        catch { return body.replaceChildren(el('p', 'muted', 'Could not load your registrations.')); }
        if (!regs.length) {
            return body.replaceChildren(el('p', '', 'You have not registered for any event yet.'), link('Browse events', '/events', 'btn'));
        }
        const ul = el('ul', 'reg-list');
        ul.append(...regs.map(r => row(r, reload)));
        body.replaceChildren(ul);
    };
    await reload();
}
