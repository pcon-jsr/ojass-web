import { api } from '../api.js';
import { heading, table, link, el, setCrumbs } from '../ui.js';
import { workspace } from './events.js';

// The whole panel for volunteers: pick an event, then check people in.
export async function checkin(root, staff, id) {
    const events = await api('/admin/events?limit=200');
    if (!id) {
        heading(root, 'Check-in', 'Choose the event you are checking people into.');
        root.append(el('section', { class: 'panel flush' }, table(['Event', 'Category', 'Registered', 'Actions'], events.map(e => [
            e.name,
            e.category,
            e.registered_count,
            link('Open check-in', `#checkin/${e.id}`)
        ]))));
        return;
    }
    const event = events.find(e => e.id === Number(id));
    if (!event)
        throw Error('Check-in is not available for this event.');
    setCrumbs([{ label: 'Check-in', href: '#checkin' }, { label: event.name }]);
    heading(root, event.name, 'Check-in');
    const ws = workspace(staff, event, { checkinOnly: true });
    root.append(el(
        'div',
        { class: 'stack' },
        ws.writable ? null : el('div', { class: 'callout warn' }, `Check-in is not open for this event (status: ${event.status}).`),
        ws.checkinNode,
        ws.registrationsNode
    ));
    await ws.load();
}
