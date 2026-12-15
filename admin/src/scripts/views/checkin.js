import { api } from '../api.js';
import { heading, table, link, el } from '../ui.js';
import { registrations } from './events.js';

// The whole panel for volunteers: pick an event, then check people in.
export async function checkin(root, staff, id) {
    const events = await api('/admin/events?limit=200');
    if (!id) {
        heading(root, 'Check-in', 'Choose the event you are checking people into.');
        root.append(table(['Event', 'Category', 'Registered', 'Actions'], events.map(e => [
            e.name,
            e.category,
            e.registered_count,
            link('Open check-in', `#checkin/${e.id}`)
        ])));
        return;
    }
    const event = events.find(e => e.id === Number(id));
    if (!event)
        throw Error('Check-in is not available for this event.');
    heading(root, event.name, 'Check-in');
    root.append(link('← Choose another event', '#checkin'));
    const grid = el('div', { class: 'page-grid' });
    root.append(grid);
    await registrations(grid, staff, event, { checkinOnly: true });
}
