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

export async function account(root, staff) {
    heading(root, 'Account');
    root.append(el('div', { class: 'page-grid' }, section('Profile', details(staff)), section('Password', el('div', { class: 'actions' }, button('Change password', () => {
        modal('Change password', [
            field('current_password', 'Current password', {
                type: 'password',
                required: true,
                maxlength: 128,
                autocomplete: 'current-password'
            }),
            field('new_password', 'New password', {
                type: 'password',
                required: true,
                maxlength: 128,
                autocomplete: 'new-password'
            })
        ], 'Update password', async (d, close) => {
            const r = await api('/admin/me/password', { method: 'POST', body: d });
            close();
            notice(r.message);
        });
    })))));
}