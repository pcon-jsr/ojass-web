import QRCode from 'qrcode';
import { api, el, link, table, title, date, button, notice, go, rupees, state } from '../lib.js';

const checkout = () =>
    new Promise((ok, fail) => {
        if (window.Razorpay) return ok();
        const s = el('script', { src: 'https://checkout.razorpay.com/v1/checkout.js' });
        s.onload = ok;
        s.onerror = () => {
            s.remove();
            fail(new Error('Could not load the payment window.'));
        };
        document.head.append(s);
    });

async function pay() {
    await checkout();
    const o = await api('/payments/orders', null, 'POST');
    new window.Razorpay({
        key: o.key_id,
        order_id: o.order_id,
        amount: o.amount,
        currency: o.currency,
        name: 'OJASS ’27',
        prefill: { name: state.me.name, email: state.me.email, contact: state.me.phone || '' },
        handler: async (r) => {
            try {
                await api('/payments/verify', r);
                state.me = await api('/me');
                go('/me');
                notice('Payment received.');
            } catch (e) {
                notice(
                    `${e.message} Refresh this page in a minute before paying again.`,
                    'warning',
                );
            }
        },
    }).open();
}

export async function me(root) {
    const m = (state.me = await api('/me'));
    const regs = await api('/me/registrations');
    root.append(
        title(m.name, 'Your fest pass'),
        el(
            'div',
            { class: 'pass' },
            el('b', {}, m.ojass_id || 'Not paid yet'),
            `@${m.username}, ${m.college}. ${m.points} points.`,
        ),
        el('p', {}, !m.paid && button(`Pay ${rupees(m.fee_paise)}`, pay)),
        // spread, because append() would print a bare false on the page
        ...(m.is_nitjsr
            ? [
                el(
                    'p',
                    {},
                    'Stay is only for students from other colleges, so it is not in your menu.',
                ),
            ]
            : []),
        el('h2', {}, 'My events'),
        table(
            ['Event', 'Starts', 'Team', 'Status'],
            regs.map((r) => [
                link(r.event.name, `/events/${r.event.slug}`),
                date(r.event.start_at),
                r.team?.name || 'Solo',
                `${r.position ? `Position ${r.position}` : r.status.toLowerCase()}${r.checked_in ? ', checked in' : ''}`,
            ]),
            'You have not registered for an event yet.',
        ),
    );
}

export async function accommodation(root) {
    const a = await api('/me/accommodation');
    const canvas = el('canvas', { 'aria-label': 'Accommodation QR code' });
    await QRCode.toCanvas(canvas, a.qr_payload, { width: 240 });
    root.append(
        title('Accommodation', 'Your stay during the fest'),
        el(
            'p',
            {},
            a.allotted
                ? `${a.hostel}, room ${a.room_number}`
                : 'Show this code at the desk to get your room.',
        ),
        canvas,
    );
}