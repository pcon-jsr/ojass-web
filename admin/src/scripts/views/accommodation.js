import { api, query } from '../api.js';
import { openScanner } from '../scanner.js';
import { toast } from '../toast.js';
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
    modal,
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

    // accepts the raw token or the whole /stay/ link a QR contains
    async function lookup(raw) {
        let token = raw.trim();
        try {
            const u = new URL(token, location.origin);
            if (u.pathname.includes('/stay/'))
                token = u.pathname.split('/stay/').pop().split('/')[0];
        }
        catch { }
        scanResult.replaceChildren();
        const data = await api(`/accommodation/scan/${encodeURIComponent(token)}`);
        scanResult.replaceChildren(details(data));
        return data;
    }

    const lookupForm = form([field('token', 'QR token or full /stay/ URL', { required: true, autocomplete: 'off' })], 'Look up', d => lookup(d.token));
    // the camera reads the participant's room QR (on their phone or printout), so nothing has to be typed
    lookupForm.querySelector('.form-actions').append(button('Scan with camera', async () => {
        try {
            await openScanner(async code => {
                await lookup(code);
                toast({ type: 'success', title: 'Accommodation found' });
                return 'Found';
            }, { once: true, prompt: "Point the camera at the participant's accommodation QR", failText: 'This is not an accommodation QR' });
        }
        catch (err) {
            notice(err.message, true);
        }
    }));
    root.append(section(
        'Look up accommodation QR',
        el('p', { class: 'muted' }, "Scan the QR from the participant's accommodation pass with the camera, or paste the token or /stay/ link from it."),
        lookupForm,
        scanResult
    ));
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
            modal(`Room for ${r.name}`, [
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
            ], 'Save allotment', async (d, close) => {
                await api(`/admin/candidates/${r.candidate_id}/accommodation`, { method: 'PUT', body: { ...d, notes: d.notes || null } });
                close();
                await reload();
                notice('Room saved.');
            });
        }), r.allotted ? button('Remove room', async () => {
            if (!confirmAction(`Remove room allotment for ${r.name}?`))
                return;
            await api(`/admin/candidates/${r.candidate_id}/accommodation`, { method: 'DELETE' });
            await reload();
            notice('Room removed.');
        }, { danger: true }) : null) : '—'
    ])));
}