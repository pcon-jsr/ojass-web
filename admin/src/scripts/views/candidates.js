import { api, query } from '../api.js';
import {
    heading,
    section,
    table,
    field,
    paginated,
    boolOptions,
    link,
    details,
    button,
    isSuper,
    confirmAction,
    notice,
    date,
    money,
    el,
    actions,
    backLink,
} from '../ui.js';

// full-width box in the page grid
const wide = s => (s.classList.add('wide'), s);

export async function candidates(root, staff, id, candidate = null) {
    if (id) {
        const path = `/admin/candidates/${id}`;
        heading(root, 'Candidate details');
        root.append(backLink('Back to candidates', '#candidates'));
        const c = candidate ?? await api(path);
        const { payments, registrations, ...profile } = c;
        root.append(el('div', { class: 'page-grid' }, wide(section(c.name, details(profile), isSuper(staff) ? button(c.is_active ? 'Deactivate candidate' : 'Activate candidate', async () => {
            if (!confirmAction(`${c.is_active ? 'Deactivate' : 'Activate'} ${c.username}?`))
                return;
            const updated = await api(path, { method: 'PATCH', body: { is_active: !c.is_active } });
            root.replaceChildren();
            await candidates(root, staff, id, { ...updated, payments, registrations });
            notice('Candidate updated.');
        }, { danger: c.is_active }) : null)), wide(section('Payments', table([
            'ID',
            'Status',
            'Amount',
            'Order ID',
            'Payment ID',
            'Failure reason',
            'Created'
        ], payments.map(p => [
            p.id,
            p.status,
            money(p.amount, p.currency),
            p.gateway_order_id,
            p.gateway_payment_id,
            p.failure_reason,
            date(p.created_at)
        ])))), wide(section('Registrations', table([
            'ID',
            'Event',
            'Status',
            'Checked in',
            'Position',
            'Team',
            'Registered'
        ], registrations.map(r => [
            r.id,
            link(r.event_name, `#events/${r.event_id}`),
            r.status,
            r.checked_in,
            r.position,
            r.team_name,
            date(r.registered_at)
        ]))))));
        return;
    }
    heading(root, 'Candidates');
    await paginated(root, [
        field('q', 'Search', { maxlength: 100, placeholder: 'Name, ID, email, phone, college' }),
        field('is_nitjsr', 'NIT JSR', { options: boolOptions }),
        field('paid', 'Paid', { options: boolOptions }),
        field('verified', 'Verified', { options: boolOptions })
    ], p => api('/admin/candidates' + query(p)), rows => table([
        'ID',
        'Name / username',
        'OJASS ID',
        'Contact',
        'College',
        'NIT JSR',
        'Verified',
        'Active',
        'Actions'
    ], rows.map(c => [
        c.id,
        `${c.name} / ${c.username}`,
        c.ojass_id,
        el('div', {}, c.email, el('br'), c.phone ?? '—'),
        c.college,
        c.is_nitjsr,
        c.email_verified,
        c.is_active,
        link('View details', `#candidates/${c.id}`)
    ])));
}