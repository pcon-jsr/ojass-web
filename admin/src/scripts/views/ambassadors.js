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
    notice,
    date,
    money,
    el,
    actions,
    backLink,
    addButton,
    modal,
    external,
} from '../ui.js';

// rupees typed in the forms <-> paise stored by the API
const toPaise = v => (v === '' || v == null ? null : Math.round(Number(v) * 100));
const toRupees = p => (p == null ? '' : p / 100);

// campus ambassadors' sign-up link: the public site lives on the admin address without "admin."
const shareLink = code => `${location.origin.replace('//admin.', '//')}/signup?ref=${encodeURIComponent(code)}`;

const rateText = a => `${money(a.rate_paise)}${a.commission_paise == null ? ' (default)' : ''}`;

const wide = s => (s.classList.add('wide'), s);

export async function ambassadors(root, staff, id, ambassador = null) {
    if (id)
        return detail(root, staff, id, ambassador);

    const bar = heading(root, 'Campus ambassadors', 'People who bring in sign-ups with their own referral code.');
    let reload = null;

    if (isSuper(staff)) {
        bar.append(addButton('Add ambassador', () => {
            modal('Add ambassador', [
                field('candidate', 'Participant', {
                    required: true, fullWidth: true, maxlength: 254,
                    placeholder: 'OJASS ID, username or email',
                }),
                field('referral_code', 'Referral code', {
                    maxlength: 20, pattern: '[A-Za-z0-9\\-]{4,20}', placeholder: 'Leave empty to generate one',
                }),
                field('commission', 'Earns per paid referral (₹)', {
                    type: 'number', min: 0, step: '0.01', placeholder: 'Empty = default rate',
                }),
            ], 'Add ambassador', async (d, close) => {
                const body = { candidate: d.candidate };
                if (d.referral_code.trim())
                    body.referral_code = d.referral_code.trim();
                if (d.commission !== '')
                    body.commission_paise = toPaise(d.commission);
                await api('/admin/ambassadors', { method: 'POST', body });
                close();
                await reload?.();
                notice('Ambassador added.');
            });
        }));
    }

    await paginated(root, [
        field('q', 'Search', { maxlength: 100, placeholder: 'Name, username, college, code' }),
        field('active', 'Active', { options: boolOptions }),
    ], p => api('/admin/ambassadors' + query(p)), (rows, load) => {
        reload = load;
        return table([
            'ID', 'Name / username', 'College', 'Code', 'Rate', 'Referrals', 'Paid', 'Earnings', 'Active', 'Actions',
        ], rows.map(a => [
            a.id,
            `${a.name} / ${a.username}`,
            a.college,
            a.referral_code,
            rateText(a),
            a.referrals,
            a.paid,
            money(a.earnings_paise),
            a.is_active,
            link('View', `#ambassadors/${a.id}`),
        ]), { empty: 'No ambassadors yet.' });
    });
}

async function detail(root, staff, id, known) {
    const path = `/admin/ambassadors/${id}`;
    heading(root, 'Ambassador');
    root.append(backLink('Back to ambassadors', '#ambassadors'));
    const a = known ?? await api(path);

    const edit = isSuper(staff) ? button('Edit ambassador', () => {
        modal(`Edit ${a.username}`, [
            field('referral_code', 'Referral code', {
                required: true, maxlength: 20, pattern: '[A-Za-z0-9\\-]{4,20}', value: a.referral_code,
            }),
            field('commission', 'Earns per paid referral (₹)', {
                type: 'number', min: 0, step: '0.01', value: toRupees(a.commission_paise),
                placeholder: `Empty = default (${money(a.rate_paise)})`,
            }),
            field('is_active', 'Status', { options: [['true', 'Active'], ['false', 'Switched off']], value: String(a.is_active) }),
            el('p', { class: 'muted full-width' }, 'Changing the code stops links that use the old code. Switching an ambassador off also stops their code at sign-up.'),
        ], 'Save changes', async (d, close) => {
            const updated = await api(path, {
                method: 'PATCH',
                body: {
                    referral_code: d.referral_code.trim(),
                    commission_paise: toPaise(d.commission),
                    is_active: d.is_active === 'true',
                },
            });
            close();
            root.replaceChildren();
            await detail(root, staff, id, updated);
            notice('Ambassador updated.');
        });
    }) : null;

    const profile = {
        name: link(a.name, `#candidates/${a.candidate_id}`),
        username: a.username,
        college: a.college,
        referral_code: a.referral_code,
        sign_up_link: external(shareLink(a.referral_code), shareLink(a.referral_code)),
        rate_per_paid_referral: rateText(a),
        referrals: a.referrals,
        paid: a.paid,
        unpaid: a.referrals - a.paid,
        earnings: money(a.earnings_paise),
        active: a.is_active,
        added: date(a.created_at),
    };

    root.append(el('div', { class: 'page-grid' }, wide(section('Details', details(profile), edit ? actions(edit) : null))));

    const holder = el('div', { class: 'page-grid' });
    root.append(holder);
    await paginated(holder, [
        field('q', 'Search', { maxlength: 100, placeholder: 'Name, username, OJASS ID, college' }),
        field('status', 'Payment', { options: [['all', 'All'], ['paid', 'Paid'], ['unpaid', 'Not paid']] }),
    ], async p => (await api(`${path}/referrals` + query(p))).items, rows => table([
        'Name / username', 'OJASS ID', 'College', 'Signed up', 'Paid', 'Paid on', 'Actions',
    ], rows.map(r => [
        `${r.name} / ${r.username}`,
        r.ojass_id,
        r.college,
        date(r.joined_at),
        r.paid,
        date(r.paid_at),
        link('View candidate', `#candidates/${r.candidate_id}`),
    ]), { empty: 'No referrals match.' }), { initial: { status: 'all' } });
    holder.firstElementChild?.classList.add('wide');
}
