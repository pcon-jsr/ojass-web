// Accommodation pass (students from other colleges, after activation): GET /me/accommodation.
// qr_payload is what the QR code must contain; the desk scans it.
import { get } from '../api.js';
import { $, el } from '../format.js';

export async function renderAccommodation(me) {
    if (me.is_nitjsr || !me.paid) return;      // the API refuses these two cases anyway

    let acc;
    try { acc = await get('/me/accommodation'); }
    catch { return; }
    $('tab-accommodation').hidden = false;      // the tabs decide when the card shows
    $('accommodation-chip').textContent = acc.allotted ? `Hostel ${acc.hostel}` : '';

    const info = el('div', 'acc-info');
    info.append(
        el('strong', '', acc.allotted ? `Hostel ${acc.hostel}, Room ${acc.room_number}` : 'No room allotted yet'),
        el('p', '', acc.allotted
            ? 'Present this QR code and a valid college ID card at the accommodation desk during check-in.'
            : 'Show this code at the accommodation desk.'));

    const qr = el('div', 'acc-qr');
    const canvas = el('canvas');
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', 'Your accommodation QR code');
    qr.append(canvas);

    const row = el('div', 'acc');
    row.append(info, qr);
    $('accommodation-body').replaceChildren(row);

    try {
        const { default: QRCode } = await import('qrcode');   // loaded only when needed
        await QRCode.toCanvas(canvas, acc.qr_payload, { width: 280, margin: 1 });   // drawn big, shown at 140px: sharp on phones
    }
    catch {
        qr.replaceWith(el('p', 'ed-note', `Pass code: ${acc.qr_payload}`));   // still usable if the QR cannot be drawn
    }
}