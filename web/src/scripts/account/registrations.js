import { del, get } from '../api.js';
import { $, button, el, link, teamSize } from '../format.js';
import { confirmDialog, toast } from '../ui/toast.js';

function tag(text, tone = '') {
    return el('span', `ed-tag ${tone}`.trim(), text);
}

function row(r, reload) {
    const li = el('li', 'acct-reg');
    const wrap = el('div', 'ed-row');

    const main = el('div', 'ed-row-main');
    main.append(link(r.event.name, `/events/${encodeURIComponent(r.event.slug)}`, 'ed-row-title'));
    const meta = [r.event.venue, teamSize(r.event)].filter(Boolean);
    if (r.team) meta.push(`as ${r.team.name}`);
    main.append(el('p', 'ed-row-meta', meta.join(' · ')));

    const side = el('div', 'ed-row-side');
    if (r.status === 'DISQUALIFIED') side.append(tag('Disqualified', 'ed-tag--bad'));
    else if (r.position) side.append(tag(`Position ${r.position}`, 'ed-tag--yellow'));
    else side.append(tag(r.checked_in ? 'Checked in' : 'Registered'));

    if (r.status === 'ACTIVE' && !r.position) {
        const path = r.team ? `/teams/${r.team.id}/events/${r.event.id}/registration` : `/events/${r.event.id}/registration`;
        side.append(button('Withdraw', 'ed-btn ed-btn--line', async e => {
            const b = e.currentTarget;
            const ok = await confirmDialog({
                title: 'Withdraw?',
                message: r.team ? `Withdraw ${r.team.name} from ${r.event.name}?` : `Withdraw from ${r.event.name}?`,
                confirmLabel: 'Withdraw', danger: true,
            });
            if (!ok) return;
            b.disabled = true;
            try {
                await del(path);
                toast.success(`Withdrew from ${r.event.name}.`);
                await reload();
            }
            catch (err) { toast.error(err.message); b.disabled = false; }
        }));
    }
    wrap.append(main, side);
    li.append(wrap);
    return li;
}

const VISIBLE_ROWS = 5;

// Caps the list's height at exactly VISIBLE_ROWS rows; rows have different heights (wrapping meta text), so measure them.
function capHeight(scroll) {
    const rows = scroll.querySelectorAll('li.acct-reg');
    if (rows.length <= VISIBLE_ROWS) {
        scroll.style.maxHeight = '';
        scroll.classList.remove('is-capped');
        return;
    }
    scroll.style.maxHeight = '';
    const limit = rows[VISIBLE_ROWS].offsetTop - rows[0].offsetTop;
    if (limit <= 0) return; // tab is hidden, nothing to measure yet; the observer below retries once it shows
    scroll.style.maxHeight = `${limit}px`;
    scroll.classList.add('is-capped');
}

export async function renderRegistrations(me) {
    const body = $('registrations-body');
    const count = $('registrations-count');
    if (!me.paid) {
        count.textContent = '';
        body.replaceChildren(el('p', 'ed-note', 'Activate your account to register for events.'));
        return;
    }
    const reload = async () => {
        let regs;
        try { regs = await get('/me/registrations'); }
        catch {
            toast.error('Could not load your registrations.');
            return body.replaceChildren(el('p', 'ed-note', 'Could not load your registrations.'));
        }
        const active = regs.filter(r => r.status === 'ACTIVE').length;
        count.textContent = `${active} active`;
        if (!regs.length) {
            const empty = el('div', 'acct-reg-empty');
            empty.append(el('p', '', 'You have not registered for any event yet.'), link('Browse events', '/events', 'ed-btn'));
            return body.replaceChildren(empty);
        }
        const ul = el('ul', 'ed-rows');
        ul.append(...regs.map(r => row(r, reload)));
        const scroll = el('div', 'acct-reg-scroll');
        scroll.append(ul);
        body.replaceChildren(scroll);
        capHeight(scroll);
    };
    // Row heights change with the width (text wraps) and the tab may start hidden, so re-measure whenever the body resizes.
    new ResizeObserver(() => {
        const scroll = body.querySelector('.acct-reg-scroll');
        if (scroll) capHeight(scroll);
    }).observe(body);
    await reload();
}