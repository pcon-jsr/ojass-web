// The OJASS ticket: [QR of the OJASS ID] [profile picture] + name and OJASS ID as text.
// Drawn on a canvas in the browser, so it can be downloaded as a JPEG without any server work.
import QRCode from 'qrcode';

const W = 1200;
const H = 520;
const INK = '#2E0238';
const YELLOW = '#FBF579';
const CORAL = '#FA625F';
const PURPLE = '#600473';
const PALE = '#FFFBD0';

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

// shrink the font until the text fits the width
function fitText(ctx, text, font, maxWidth, start, min = 28) {
    let size = start;
    do { ctx.font = font(size); size -= 2; } while (ctx.measureText(text).width > maxWidth && size > min);
    return ctx.font;
}

export async function drawTicket(canvas, { name, ojassId, avatarUrl }) {
    const qr = document.createElement('canvas');
    const [photo] = await Promise.all([
        loadImage(samePath(avatarUrl)),
        QRCode.toCanvas(qr, ojassId, { width: 340, margin: 0, color: { dark: INK, light: '#FFFFFF' } }),
        Promise.resolve(document.fonts?.load('48px Ngetic')).catch(() => {}),   // so the heading font is ready to draw
    ]);

    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');

    // background: berry sunrise
    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, PURPLE); bg.addColorStop(.55, INK); bg.addColorStop(1, '#1d0426');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);
    const glow = ctx.createRadialGradient(W, 0, 20, W, 0, 520);
    glow.addColorStop(0, 'rgba(250,98,95,.55)'); glow.addColorStop(1, 'rgba(250,98,95,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);

    // frame
    ctx.strokeStyle = YELLOW; ctx.lineWidth = 6;
    ctx.strokeRect(14, 14, W - 28, H - 28);

    // 1) QR (white panel so scanners read it)
    const qx = 60, qy = 90, qs = 340;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(qx - 20, qy - 20, qs + 40, qs + 40);
    ctx.drawImage(qr, qx, qy, qs, qs);
    ctx.fillStyle = YELLOW;
    ctx.font = '600 22px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('SCAN AT THE DESK', qx + qs / 2, qy + qs + 62);

    // 2) profile picture
    const px = 450, py = 70, ps = 380;
    ctx.fillStyle = YELLOW;
    ctx.fillRect(px - 8, py - 8, ps + 16, ps + 16);
    ctx.save();
    ctx.beginPath(); ctx.rect(px, py, ps, ps); ctx.clip();
    drawCover(ctx, photo, px, py, ps, ps);
    ctx.restore();

    // 3) name + OJASS ID as text
    const tx = 880, tw = W - tx - 50;
    ctx.textAlign = 'left';
    ctx.fillStyle = CORAL;
    ctx.font = '700 20px system-ui, sans-serif';
    ctx.fillText('NAME', tx, 130);
    ctx.fillStyle = PALE;
    ctx.font = fitText(ctx, name, s => `${s}px Ngetic, Georgia, serif`, tw, 54);
    // wrap long names on two lines at most
    const words = name.split(' ');
    let lines = [name];
    if (ctx.measureText(name).width > tw && words.length > 1) {
        const half = Math.ceil(words.length / 2);
        lines = [words.slice(0, half).join(' '), words.slice(half).join(' ')];
        ctx.font = fitText(ctx, lines.reduce((a, b) => (a.length > b.length ? a : b)), s => `${s}px Ngetic, Georgia, serif`, tw, 46);
    }
    lines.forEach((line, i) => ctx.fillText(line, tx, 190 + i * 56));

    ctx.fillStyle = CORAL;
    ctx.font = '700 20px system-ui, sans-serif';
    ctx.fillText('OJASS ID', tx, 340);
    ctx.fillStyle = YELLOW;
    ctx.font = fitText(ctx, ojassId, s => `${s}px Ngetic, Georgia, serif`, tw, 60);
    ctx.fillText(ojassId, tx, 405);

    // header / footer
    ctx.fillStyle = PALE;
    ctx.font = '400 30px Ngetic, Georgia, serif';
    ctx.textAlign = 'left';
    ctx.fillText("OJASS '27", 60, 62);
    ctx.textAlign = 'right';
    ctx.font = '600 18px system-ui, sans-serif';
    ctx.fillText('ETERNAL EPOCH  ·  NIT JAMSHEDPUR', W - 50, 62);
    ctx.fillStyle = 'rgba(255,251,208,.7)';
    ctx.fillText('Entry pass. Carry it with a photo ID.', W - 50, H - 40);
}

// JPEG file for download (JPEG has no transparency; the ticket is fully painted, so that is fine)
export const ticketBlob = canvas => new Promise((resolve, reject) =>
    canvas.toBlob(b => (b ? resolve(b) : reject(new Error('Could not create the ticket image.'))), 'image/jpeg', 0.92));

export async function downloadTicket(canvas, ojassId) {
    const blob = await ticketBlob(canvas);
    const url = URL.createObjectURL(blob);
    const a = Object.assign(document.createElement('a'), { href: url, download: `OJASS-ticket-${ojassId}.jpg` });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
}
