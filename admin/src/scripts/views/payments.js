import { api, query } from '../api.js';
import {
    heading,
    table,
    field,
    paginated,
    payStatuses,
    isSuper,
    button,
    confirmAction,
    notice,
    money,
    date,
    link,
} from '../ui.js';

export async function payments(root, staff) {
    heading(root, 'Payments', 'Amounts are displayed in rupees. Only flagged duplicate payments can be refunded here.');
    await paginated(root, [
        field('status', 'Status', { options: [['', 'All'], ...payStatuses] }),
        field('flagged', 'Flagged only', { options: [['false', 'No'], ['true', 'Yes']], value: 'false' }),
        field('candidate_id', 'Candidate ID', { type: 'number', min: 1 })
    ], p => api('/admin/payments' + query(p)), (rows, reload) => table([
        'ID',
        'Candidate',
        'Status',
        'Amount',
        'Order ID',
        'Payment ID',
        'Reason',
        'Time',
        'Actions'
    ], rows.map(p => [
        p.id,
        link(`${p.candidate.name} (${p.candidate.ojass_id ?? p.candidate.username})`, `#candidates/${p.candidate.id}`),
        p.status,
        money(p.amount, p.currency),
        p.gateway_order_id,
        p.gateway_payment_id,
        p.failure_reason,
        date(p.created_at),
        isSuper(staff) && p.status === 'PENDING' && p.failure_reason === 'duplicate_payment_needs_refund' && p.gateway_payment_id ? button('Refund duplicate', async () => {
            if (!confirmAction(`Refund ${money(p.amount, p.currency)} for payment #${p.id}? This sends a real refund request.`))
                return;
            await api(`/admin/payments/${p.id}/refund`, { method: 'POST' });
            await reload();
            notice('Refund completed.');
        }, { danger: true }) : '—'
    ])));
}
