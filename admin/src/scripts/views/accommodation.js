import { api, query } from '../api.js';
import {
    heading,
    section,
    table,
    field,
    paginated,
    boolOptions,
    canAllot,
    button,
    form,
    notice,
    confirmAction,
    details,
    el,
    actions,
    date,
    link,
} from '../ui.js';

export async function accommodation(root, staff) {
    heading(root, 'Accommodation', 'Paid participants from other colleges.');
    const scanResult = el('div');
    root.append(section('Look up accommodation QR', form([field('token', 'QR token or full /stay/ URL', { required: true })], 'Look up', async (d) => {
        let token = d.token.trim();
        try {
            const u = new URL(token, location.origin);
            if (u.pathname.includes('/stay/'))
                token = u.pathname.split('/stay/').pop().split('/')[0];
        }
        catch { }
        scanResult.replaceChildren();
        scanResult.append(details(await api(`/accommodation/scan/${encodeURIComponent(token)}`)));
    }), scanResult));
    const edit = el('div');
    root.append(edit);
    await paginated(root, [
        field('q', 'Search', { maxlength: 100 }),
        field('hostel', 'Hostel', { maxlength: 60 }),
        field('assigned', 'Allotted', { options: boolOptions })
    ], p => api('/admin/accommodation' + query(p)), (rows, reload) => table([
        'Candidate',
        'OJASS ID',
        'College / phone',
        'Hostel',
        'Room',
        'Notes',
        'Allotted at',
        'Actions'
    ], rows.map(r => [
        link(`${r.name} (${r.username})`, `#candidates/${r.candidate_id}`),
        r.ojass_id,
        `${r.college} / ${r.phone ?? '—'}`,
        r.hostel,
        r.room_number,
        r.notes,
        date(r.allotted_at),
        canAllot(staff) ? actions(button(r.allotted ? 'Edit room' : 'Allot room', () => {
            edit.replaceChildren(section(`Room for ${r.name}`, form([
                field('hostel', 'Hostel', {
                    required: true,
                    maxlength: 60,
                    value: r.hostel
                }),
                field('room_number', 'Room number', {
                    required: true,
                    maxlength: 20,
                    value: r.room_number
                }),
                field('notes', 'Notes', { maxlength: 200, value: r.notes, fullWidth: true })
            ], 'Save allotment', async (d) => {
                await api(`/admin/candidates/${r.candidate_id}/accommodation`, { method: 'PUT', body: { ...d, notes: d.notes || null } });
                edit.replaceChildren();
                await reload();
                notice('Room saved.');
            }, { onCancel: () => edit.replaceChildren() })));
            edit.scrollIntoView({ block: 'start' });
        }), r.allotted ? button('Remove room', async () => {
            if (!confirmAction(`Remove room allotment for ${r.name}?`))
                return;
            await api(`/admin/candidates/${r.candidate_id}/accommodation`, { method: 'DELETE' });
            edit.replaceChildren();
            await reload();
            notice('Room removed.');
        }, { danger: true }) : null) : '—'
    ])));
}
