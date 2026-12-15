// Accommodation pass (students from other colleges, after activation): GET /me/accommodation.
// qr_payload is what the QR code must contain; the desk scans it.
import { get } from '../api.js';
import { $, el } from '../format.js';

export async function renderAccommodation(me) {
    const card = $('accommodation');
    if (me.is_nitjsr || !me.paid) return;      // the API refuses these two cases anyway
    let acc;
    try { acc = await get('/me/accommodation'); }
    catch { return; }
    card.hidden = false;

    const info = acc.allotted
        ? el('p', '', `Hostel ${acc.hostel}, room ${acc.room_number}`)
        : el('p', 'muted', 'No room allotted yet. Show this code at the accommodation desk.');
    const canvas = el('canvas', 'qr');
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', 'Your accommodation QR code');
    $('accommodation-body').replaceChildren(info, canvas);

    try {
        const { default: QRCode } = await import('qrcode');   // loaded only when needed
        await QRCode.toCanvas(canvas, acc.qr_payload, { width: 220, margin: 1 });
    }
    catch {
        canvas.replaceWith(el('p', 'muted', `Pass code: ${acc.qr_payload}`));   // still usable if the QR cannot be drawn
    }
}
