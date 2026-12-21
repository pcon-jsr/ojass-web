import { api, query } from '../api.js';
import {
    el,
    heading,
    section,
    table,
    field,
    paginated,
    date,
    money,
    jsonDetails,
    link,
    form,
    notice,
    details,
    button,
    modal,
} from '../ui.js';

export async function dashboard(root) {
    heading(root, 'Dashboard', 'Festival registration and event statistics');
    const s = await api('/admin/stats');
    root.append(section('Overview', el('div', { class: 'cards' }, Object.entries({
        Candidates: s.candidates_total,
        Verified: s.candidates_verified,
        Paid: s.candidates_paid,
        'Paid (NIT JSR)': s.candidates_paid_nitjsr,
        'Paid (other colleges)': s.candidates_paid_others,
        Revenue: money(s.revenue_paise)
    }).map(([k, v]) => el('div', {}, k, el('strong', {}, v))))), section('Events', table(['Event', 'Status', 'Capacity', 'Registered', 'Checked in'], s.events.map(e => [
        link(e.name, `#events/${e.id}`),
        e.status,
        e.max_participants,
        e.registered,
        e.checked_in
    ]))));
}

export async function audit(root) {
    heading(root, 'Audit log');
    await paginated(root, [
        field('entity', 'Entity'),
        field('action', 'Action'),
        field('actor_id', 'Actor ID', { type: 'number', min: 1 }),
        field('entity_id', 'Entity ID')
    ], p => api('/admin/audit-log' + query(p)), rows => table([
        'ID',
        'Time',
        'Actor',
        'Action',
        'Entity',
        'IP',
        'Changes'
    ], rows.map(r => [
        r.id,
        date(r.created_at),
        `${r.actor_type}: ${r.actor_username ?? r.actor_id ?? '—'}`,
        r.action,
        `${r.entity} / ${r.entity_id ?? '—'}`,
        r.ip,
        el('div', {}, jsonDetails('Before', r.before), jsonDetails('After', r.after))
    ])));
}

// Popup used by both the account menu and the Account page
export function changePassword() {
    modal('Change password', [
        field('current_password', 'Current password', {
            type: 'password',
            required: true,
            maxlength: 128,
            autocomplete: 'current-password',
            fullWidth: true
        }),
        field('new_password', 'New password', {
            type: 'password',
            required: true,
            maxlength: 128,
            autocomplete: 'new-password',
            fullWidth: true
        }),
        field('confirm_password', 'Confirm new password', {
            type: 'password',
            required: true,
            maxlength: 128,
            autocomplete: 'new-password',
            fullWidth: true
        })
    ], 'Update password', async ({ confirm_password, ...d }, close) => {
        if (d.new_password !== confirm_password)
            throw Error('The new passwords do not match.');
        const r = await api('/admin/me/password', { method: 'POST', body: d });
        close();
        notice(r?.message || 'Password updated.');
    });
}

const roleNames = { SUPERADMIN: 'Superadmin', EVENT_COORDINATOR: 'Event coordinator', VOLUNTEER: 'Volunteer', VIEWER: 'Viewer' };

export async function account(root, staff) {
    heading(root, 'My account', 'Your sign-in details and password.');
    const shown = Object.fromEntries(Object.entries(staff).map(([k, v]) => [
        k,
        k === 'role' ? (roleNames[v] ?? v) : /_at$/.test(k) && v ? date(v) : v
    ]));
    root.append(el(
        'div',
        { class: 'page-grid' },
        section('Profile', el('div', { class: 'profile-head' }, el('span', { class: 'avatar large', 'aria-hidden': 'true' }, (staff.name || staff.username || '?').charAt(0).toUpperCase()), el('div', {}, el('strong', {}, staff.name || staff.username), el('div', { class: 'muted' }, roleNames[staff.role] ?? staff.role))), details(shown)),
        section('Password', el('p', { class: 'muted' }, 'Choose a strong password you do not use anywhere else.'), button('Change password', changePassword, { primary: true }))
    ));
}
