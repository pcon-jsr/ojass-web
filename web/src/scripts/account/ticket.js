// The OJASS ticket (portrait, shown on a phone at the gate). Drawn on a canvas in the browser and downloaded as a PNG.
//
//   [ notice on black: "This is your ticket" ]
//   [ cream pass: OJASS '27, ID, big QR, name, event, venue, photo ]
//   - - - - - - - - - - - - - - tear-off line - - - - - - - - - - - - - -
//   [ the website hero: sunburst, the website hero picture ]
//
// The QR holds a link to /ticket/?c=<code> (shows the holder's details) when the API sends a ticket_code,
// otherwise just the OJASS ID, which is what the check-in desk types or scans.
// Colours come from the "Berry Sunrise" theme in styles/global.css.
import QRCode from 'qrcode';

const W = 900;
const H = 1440;
const TEAR = 1000;              // y of the tear-off line; the hero strip is below it
const R = 0;                    // corner radius (0 = sharp corners)
const INK = '#2E0238';
const YELLOW = '#FBF579';
const CORAL = '#FA625F';
const PALE = '#FFFBD0';
const PAPER = '#FFFCCF';          // same cream as the hero picture
const TITLE = '#C2385A';          // "OJASS '27"
const DISPLAY = 'Ngetic, Georgia, serif';
const UI = 'Montserrat, system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif';

// Montserrat is bundled in public/fonts, so the canvas does not depend on a font CDN
async function loadFonts() {
    try {
        if (!document.fonts.check('600 16px Montserrat')) {
            const f = new FontFace('Montserrat', 'url(/fonts/montserrat-latin.woff2)', { weight: '100 900' });
            document.fonts.add(await f.load());
        }
        await document.fonts.load('600 16px Montserrat');
        await document.fonts.load('48px Ngetic');
    } catch { /* falls back to system fonts */ }
}


// Always load the picture through this site (/files/...), never from another origin, or the canvas
// could not be exported. The API sends an absolute URL, so keep only its path.
const samePath = url => { try { const u = new URL(url, location.href); return u.pathname + u.search; } catch { return url; } };

function loadImage(src) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('Could not load your profile picture.'));
        img.src = src;
    });
}

// "cover": fill the box with the picture, cropping the overflow, never stretching it
function drawCover(ctx, img, x, y, w, h) {
    const scale = Math.max(w / img.width, h / img.height);
    const sw = w / scale, sh = h / scale;
    ctx.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, x, y, w, h);
}

function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
}

// shrink the font until the text fits the width
function fitText(ctx, text, font, maxWidth, start, min = 20) {
    let size = start;
    do { ctx.font = font(size); size -= 2; } while (ctx.measureText(text).width > maxWidth && size > min);
    return ctx.font;
}

// last resort for very long text: cut it and add an ellipsis
function ellipsis(ctx, text, maxWidth) {
    if (ctx.measureText(text).width <= maxWidth) return text;
    while (text.length > 1 && ctx.measureText(`${text}…`).width > maxWidth) text = text.slice(0, -1);
    return `${text.trimEnd()}…`;
}

const label = (ctx, text, x, y) => {
    ctx.fillStyle = 'rgba(46,2,56,.6)';
    ctx.font = `600 17px ${UI}`;
    ctx.textAlign = 'left';
    ctx.fillText(text, x, y);
};

export async function drawTicket(out, { name, college, ojassId, avatarUrl, ticketCode }) {
    const heroImage = loadImage('/ticket-hero.jpg');       // the website hero (public/ticket-hero.jpg)
    const qr = document.createElement('canvas');
    const payload = ticketCode ? `${location.origin}/ticket/?c=${encodeURIComponent(ticketCode)}` : ojassId;
    const [photo] = await Promise.all([
        loadImage(samePath(avatarUrl)),
        QRCode.toCanvas(qr, payload, { width: 440, margin: 0, errorCorrectionLevel: 'M', color: { dark: INK, light: PAPER } }),
        loadFonts(),   // so the fonts are ready to draw
    ]);

    const canvas = document.createElement('canvas');   // the pass itself; framed with a notice at the very end
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, W, H);

    // everything is cut to the rounded ticket shape
    ctx.save();
    roundRect(ctx, 0, 0, W, H, R);
    ctx.clip();

    // ---- top: the cream pass ----
    ctx.fillStyle = PAPER;
    ctx.fillRect(0, 0, W, TEAR);
    // double border, as on the reference ticket: a straight inner line with square corners, and an outer line
    // whose corners scoop inwards in a quarter circle. Both stop a little above the tear-off line.
    const O = 17, I = 27, SC = 27, END = TEAR - 36;
    ctx.strokeStyle = 'rgba(240,110,105,.75)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(I, END); ctx.lineTo(I, I); ctx.lineTo(W - I, I); ctx.lineTo(W - I, END);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(O, END);
    ctx.lineTo(O, O + SC);
    ctx.arc(O, O, SC, Math.PI / 2, 0, true);
    ctx.lineTo(W - O - SC, O);
    ctx.arc(W - O, O, SC, Math.PI, Math.PI / 2, true);
    ctx.lineTo(W - O, END);
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = TITLE;
    ctx.font = `400 74px ${DISPLAY}`;
    ctx.fillText("OJASS '27", 60, 112);
    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(46,2,56,.65)';
    ctx.font = `600 16px ${UI}`;
    ctx.fillText('OJASS ID / CHECKIN CODE', W - 60, 84);
    ctx.fillStyle = INK;
    ctx.font = `700 28px ${UI}`;
    ctx.fillText(ojassId, W - 60, 120);

    // QR
    const qs = qr.width, qx = (W - qs) / 2, qy = 175;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(qr, qx, qy);
    ctx.imageSmoothingEnabled = true;

    // holder details + photo (kept well below the QR code)
    const ph = { w: 210, h: 250 }, phx = W - 60 - ph.w, phy = TEAR - 62 - ph.h;
    const tw = phx - 60 - 40;
    label(ctx, 'PARTICIPANT NAME', 60, phy + 12);
    ctx.fillStyle = INK;
    const upper = (name || '').toUpperCase();
    ctx.font = fitText(ctx, upper, s => `400 ${s}px ${DISPLAY}`, tw, 52, 30);
    ctx.fillText(ellipsis(ctx, upper, tw), 60, phy + 62);
    // college and venue: same font as the name, kept small, on one line each
    const small = (labelText, text, labelY, textY) => {
        label(ctx, labelText, 60, labelY);
        ctx.fillStyle = INK;
        ctx.font = fitText(ctx, text, px => `400 ${px}px ${DISPLAY}`, tw, 30, 16);
        ctx.fillText(ellipsis(ctx, text, tw), 60, textY);
    };
    small('COLLEGE', (college || '').toUpperCase(), phy + 114, phy + 150);
    small('VENUE', 'NIT JAMSHEDPUR, ADITYAPUR, JHARKHAND', phy + 202, phy + 238);

    ctx.save();
    roundRect(ctx, phx, phy, ph.w, ph.h, 0);
    ctx.clip();
    drawCover(ctx, photo, phx, phy, ph.w, ph.h);
    ctx.restore();
    ctx.strokeStyle = 'rgba(46,2,56,.35)'; ctx.lineWidth = 3;
    roundRect(ctx, phx, phy, ph.w, ph.h, 0); ctx.stroke();

    // ---- bottom: the hero ----
    const hero = await heroImage;
    ctx.save();
    ctx.beginPath(); ctx.rect(0, TEAR, W, H - TEAR); ctx.clip();
    drawCover(ctx, hero, 0, TEAR, W, H - TEAR);
    ctx.restore();

    // tear-off line
    ctx.setLineDash([21, 15]);
    ctx.strokeStyle = 'rgba(46,2,56,.85)'; ctx.lineWidth = 4.5;
    ctx.beginPath(); ctx.moveTo(30, TEAR); ctx.lineTo(W - 30, TEAR); ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    // notches on both sides of the tear-off line (transparent)
    ctx.globalCompositeOperation = 'destination-out';
    for (const x of [0, W]) { ctx.beginPath(); ctx.arc(x, TEAR, 27, 0, Math.PI * 2); ctx.fill(); }
    ctx.globalCompositeOperation = 'source-over';

    // ---- the final picture: a notice on black, then the pass ----
    const PAD = 60, TOP = 235, CW = W + PAD * 2, CH = TOP + H + PAD;
    out.width = CW;
    out.height = CH;
    const o = out.getContext('2d');
    o.fillStyle = '#000';
    o.fillRect(0, 0, CW, CH);
    o.textAlign = 'center';
    o.fillStyle = '#fff';
    o.font = `800 48px ${UI}`;
    o.fillText('THIS IS YOUR TICKET', CW / 2, 88);
    o.fillStyle = 'rgba(255,255,255,.82)';
    o.font = `500 24px ${UI}`;
    o.fillText('Please show this QR code on your phone at the', CW / 2, 134);
    o.fillText('entry desk when you arrive at the venue', CW / 2, 168);
    o.drawImage(canvas, PAD, TOP);
}

// PNG file for download (keeps the rounded corners and notches transparent)
export const ticketBlob = canvas => new Promise((resolve, reject) =>
    canvas.toBlob(b => (b ? resolve(b) : reject(new Error('Could not create the ticket image.'))), 'image/png'));

export async function downloadTicket(canvas, ojassId) {
    const blob = await ticketBlob(canvas);
    const url = URL.createObjectURL(blob);
    const a = Object.assign(document.createElement('a'), { href: url, download: `OJASS-ticket-${ojassId}.png` });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
}