// Account activation = paying the registration fee through Razorpay.
//   POST /payments/orders   -> order for Checkout (amount comes from the server)
//   Razorpay Checkout       -> candidate pays
//   POST /payments/verify   -> server checks the signature and asks Razorpay; settles the payment
//   GET  /payments/status   -> polled if the webhook is still on its way
// /me then reports paid = true and an ojass_id: that is what "activated" means.
import { get, post } from '../api.js';
import { $, button, el, link, rupees } from '../format.js';
import { show } from '../form.js';
import { toast } from '../ui/toast.js';
import { avatarPicker } from './avatar.js';
import { downloadTicket, drawTicket } from './ticket.js';

const CHECKOUT = 'https://checkout.razorpay.com/v1/checkout.js';
const sleep = ms => new Promise(r => setTimeout(r, ms));

function loadCheckout() {
    if (window.Razorpay) return Promise.resolve();
    return new Promise((resolve, reject) => {
        const s = el('script');
        s.src = CHECKOUT;
        s.onload = resolve;
        s.onerror = () => reject(new Error('Could not open the payment window. Check your connection and try again.'));
        document.head.append(s);
    });
}

// After Checkout succeeds: verify now, and fall back to polling while the webhook settles it.
async function confirmPayment(r) {
    try {
        const s = await post('/payments/verify', {
            razorpay_order_id: r.razorpay_order_id,
            razorpay_payment_id: r.razorpay_payment_id,
            razorpay_signature: r.razorpay_signature,
        });
        if (s.paid) return true;
    }
    catch (err) {
        if (![409, 502].includes(err.status)) throw err;      // "not confirmed yet" / gateway hiccup: keep waiting
    }
    for (let i = 0; i < 20; i++) {
        await sleep(3000);
        if ((await get('/payments/status')).paid) return true;
    }
    return false;
}

async function pay(me, out, btn, refresh) {
    btn.disabled = true;
    show(out, '');
    try {
        await loadCheckout();
        const order = await post('/payments/orders');
        const checkout = new window.Razorpay({
            key: order.key_id,
            amount: order.amount,
            currency: order.currency,
            order_id: order.order_id,
            name: "OJASS '27",
            description: 'Registration fee',
            prefill: { name: me.name, email: me.email, contact: me.phone || '' },
            theme: { color: '#600473' },
            modal: { ondismiss: () => { btn.disabled = false; } },
            handler: async response => {
                show(out, 'Payment received. Confirming it…');
                try {
                    if (await confirmPayment(response)) {
                        toast.success('Payment confirmed. Your account is active.');
                        return refresh();
                    }
                    show(out, 'We have not got the confirmation yet. If money was deducted, your account activates by itself within a few minutes. Refresh this page to check.', 'warn');
                }
                catch (err) { show(out, ''); toast.error(err.message); }
            },
        });
        checkout.on('payment.failed', r => {
            show(out, '');
            toast.error(r.error?.description || 'The payment failed. You can try again.');
            btn.disabled = false;
        });
        checkout.open();
    }
    catch (err) {
        toast.error(err.message);
        btn.disabled = false;
    }
}

const steps = current => {
    const ol = el('ol', 'act-steps');
    [['1', 'Profile picture'], ['2', 'Payment']].forEach(([n, label], i) => {
        const state = i + 1 < current ? 'done' : i + 1 === current ? 'now' : '';
        const li = el('li', `act-step ${state}`.trim());
        li.append(el('span', 'act-step-n', state === 'done' ? '✓' : n), el('span', '', label));
        ol.append(li);
    });
    return ol;
};

// The ticket (QR of the OJASS ID + profile picture + name and ID as text) is only drawn when the button is
// pressed, then saved as a JPEG. It is not shown on the page.
function ticketButton(me, out) {
    return button('Download my ticket', 'ed-btn ed-btn--block', async e => {
        const btn = e.currentTarget;
        btn.disabled = true;
        show(out, '');
        try {
            const canvas = document.createElement('canvas');
            await drawTicket(canvas, {
                name: me.name, college: me.college, ojassId: me.ojass_id,
                avatarUrl: me.avatar_url, ticketCode: me.ticket_code,
            });
            await downloadTicket(canvas, me.ojass_id);
        }
        catch (err) { toast.error(err.message || 'Could not create your ticket.'); }
        btn.disabled = false;
    });
}

export async function renderActivation(me, refresh) {
    const body = $('activation-body');
    const chip = $('activation-chip');
    chip.hidden = false;
    chip.textContent = me.paid ? 'Active' : 'Pending';
    chip.className = `ed-tag ${me.paid ? '' : 'ed-tag--warn'}`.trim();

    if (me.paid) {
        const out = el('p', 'form-status');
        out.hidden = true;
        // paid before profile pictures existed: the ticket needs one first
        let ticket;
        if (me.avatar_url) ticket = ticketButton(me, out);
        else {
            ticket = el('div', 'act-body');
            ticket.append(el('p', '', 'Add your profile picture to get your ticket.'), avatarPicker(me, refresh));
        }
        body.replaceChildren(
            el('p', 'act-label', 'Your OJASS ID:'),
            el('p', 'act-id', me.ojass_id),
            ticket, out,
            el('p', 'ed-note', 'Your ticket has the same ID as a QR code. Keep it handy: the desk scans it at check-in.'));
        return;
    }

    // Step 1: profile picture
    if (!me.avatar_url) {
        body.replaceChildren(
            steps(1),
            el('p', '', 'Activation has two steps. First, add a profile picture. Then pay the fee to get your OJASS ID and ticket.'),
            avatarPicker(me, refresh));
        return;
    }

    // Step 2: payment
    let last = null;
    try { last = (await get('/payments/status')).last_status; } catch { /* the pay button still works */ }
    const note = {
        PENDING: 'You started a payment earlier but it was not completed.',
        FAILED: 'Your last payment did not go through.',
    }[last];

    const out = el('p', 'form-status');
    out.hidden = true;
    const btn = button(`Pay ${rupees(me.fee_paise)} and activate`, 'ed-btn ed-btn--block ed-btn--lg', () => pay(me, out, btn, refresh));
    const change = el('details', 'ticket-change');
    change.append(el('summary', '', 'Change profile picture'), avatarPicker(me, refresh));

    body.replaceChildren(
        steps(2),
        el('p', '', `Profile picture saved. Last step: pay the one-time fee of ${rupees(me.fee_paise)}${me.is_nitjsr ? ' (NIT Jamshedpur rate)' : ''} to register for events, create teams and get your OJASS ID and ticket.`),
        ...(note ? [el('p', 'ed-note', note)] : []),
        out, btn, change,
    );
}
