import { clearSession, session } from './session.js';
import { confirmDialog } from './ui/toast.js';

const TEXT = 'Eternal Epoch';
const FONT = 'Ngetic, Georgia, serif';
const WIDTH = 0.97; // wordmark width as a fraction of its box
const STEP = 2; // css px between particles
const PUSH = 0.55; // push radius x font size
const SPRING = 0.014,
    DAMPING = 0.9;
const LEVELS = 12;

const hex = (v) => {
    const h = v.trim().replace('#', '');
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
};
const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));

class Wordmark {
    constructor(box, canvas) {
        this.box = box;
        this.canvas = canvas;
        this.ctx = canvas.getContext('2d');
        this.pointer = { x: -9999, y: -9999, active: false };
        this.visible = false;
        this.idle = false;
        this.raf = 0; // the loop only runs while the wordmark is on screen and something is moving (see wake)
        this.ready = false;
        this.reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

        const css = getComputedStyle(document.documentElement);
        const [a, b, c] = ['--mark-0', '--mark-1', '--mark-2'].map((n) => hex(css.getPropertyValue(n) || '#C9A2FF'));
        this.colours = Array.from({ length: LEVELS }, (_, i) => {
            const u = i / (LEVELS - 1);
            const rgb = u < 0.5 ? mix(a, b, u * 2) : mix(b, c, (u - 0.5) * 2);
            return `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`;
        });

        const move = (e) => {
            const p = e.touches ? e.touches[0] : e;
            this.pointer.x = p.clientX;
            this.pointer.y = p.clientY;
            this.pointer.active = true;
            this.idle = false;
            this.wake();
        };
        ['pointermove', 'pointerdown', 'touchmove'].forEach((n) => addEventListener(n, move, { passive: true }));
        ['touchend', 'blur'].forEach((n) => addEventListener(n, () => (this.pointer.active = false)));
        document.addEventListener('mouseleave', () => (this.pointer.active = false));

        new IntersectionObserver(
            ([e]) => {
                this.visible = e.isIntersecting;
                if (this.visible) this.wake();
            },
            { rootMargin: '80px' },
        ).observe(box);

        addEventListener('resize', () => {
            clearTimeout(this._t);
            this._t = setTimeout(() => {
                if (this.box.clientWidth !== this._w) this.build();
            }, 200);
        });

        const fonts = document.fonts ? document.fonts.load(`100px Ngetic`) : Promise.resolve();
        fonts.then(() => {
            this.build();
            this.ready = true;
            this.wake();
        });
    }

    /** Start the frame loop if it is not running. It stops itself when off-screen or at rest. */
    wake() {
        if (this.raf || !this.ready) return;
        this.raf = requestAnimationFrame(() => {
            this.raf = 0;
            this.update();
            if (this.visible && !this.idle) this.wake();
        });
    }

    build() {
        const dpr = (this.dpr = Math.min(devicePixelRatio || 1, 2));
        const cssW = (this._w = this.box.clientWidth);
        const W = Math.round(cssW * dpr); // whole device pixels (fractional sizes break the pixel indexing)

        const probe = document.createElement('canvas').getContext('2d');
        probe.font = `100px ${FONT}`;
        const size = (100 * W * WIDTH) / probe.measureText(TEXT).width;
        probe.font = `${size}px ${FONT}`;
        const m = probe.measureText(TEXT);
        const pad = Math.round(size * 0.04);
        const asc = Math.ceil(m.actualBoundingBoxAscent),
            desc = Math.ceil(m.actualBoundingBoxDescent);
        const H = asc + desc + pad * 2;

        this.canvas.width = W;
        this.canvas.height = H;
        this.canvas.style.height = `${H / dpr}px`;

        const off = document.createElement('canvas');
        off.width = W;
        off.height = H;
        const g = off.getContext('2d', { willReadFrequently: true });
        g.font = `${size}px ${FONT}`;
        g.textAlign = 'center';
        g.fillStyle = '#000';
        g.strokeStyle = '#000';
        g.lineWidth = size * 0.012;
        g.lineJoin = 'round';
        g.fillText(TEXT, W / 2, pad + asc);
        g.strokeText(TEXT, W / 2, pad + asc);

        const step = (this.step = Math.max(2, Math.round(STEP * dpr)));
        const data = g.getImageData(0, 0, W, H).data;
        this.size = size;
        this.particles = [];
        for (let y = 0; y < H; y += step)
            for (let x = 0; x < W; x += step)
                if (data[(y * W + x) * 4 + 3] > 70) this.particles.push({ hx: x, hy: y, x, y, vx: 0, vy: 0 });
        this.idle = false;
        this.wake();
    }

    update() {
        const P = this.particles;
        if (!this.visible || !P || !P.length) return;
        const r = this.canvas.getBoundingClientRect();
        const dpr = this.dpr,
            ptr = this.pointer;
        const R = this.size * PUSH;
        const px = (ptr.x - r.left) * dpr,
            py = (ptr.y - r.top) * dpr;
        const near = !this.reduce && ptr.active && px > -R && px < this.canvas.width + R && py > -R && py < this.canvas.height + R;
        if (this.idle && !near) return; // nothing is moving: leave the last frame on screen

        const maxD = this.size * 0.6,
            sq = Math.ceil(this.step * 0.9);
        const buckets = Array.from({ length: LEVELS }, () => []);
        let energy = 0;
        for (const p of P) {
            if (near) {
                const dx = p.x - px,
                    dy = p.y - py,
                    d = Math.hypot(dx, dy) || 1;
                if (d < R) {
                    const f = 1 - d / R;
                    p.vx += (dx / d) * f * 3 + (Math.random() - 0.5) * f * 2;
                    p.vy += (dy / d) * f * 3 + (Math.random() - 0.5) * f * 2 - f * 0.6;
                }
            }
            const ox = p.x - p.hx,
                oy = p.y - p.hy;
            p.vx = (p.vx - ox * SPRING) * DAMPING;
            p.vy = (p.vy - oy * SPRING) * DAMPING;
            p.x += p.vx;
            p.y += p.vy;
            energy += Math.abs(p.vx) + Math.abs(p.vy) + Math.abs(ox) + Math.abs(oy);
            buckets[Math.round(Math.min(1, Math.hypot(ox, oy) / maxD) * (LEVELS - 1))].push(p);
        }
        const c = this.ctx;
        c.clearRect(0, 0, this.canvas.width, this.canvas.height);
        buckets.forEach((list, i) => {
            if (!list.length) return;
            c.fillStyle = this.colours[i];
            for (const p of list) c.fillRect(p.x, p.y, sq, sq);
        });
        if (!near && energy < P.length * 0.02) this.idle = true;
    }
}

// Register and Log in are for visitors who are not logged in. A logged-in person who clicks one is asked,
// then logged out (server session ended, local session removed) and taken to the page.
async function logout(token) {
    try { await fetch('/api/auth/logout', { method: 'POST', headers: { Authorization: `Bearer ${token}` } }); }
    catch { /* offline: still drop the local session */ }
    clearSession();
}

function guardAuthLinks(footer) {
    footer.addEventListener('click', async (e) => {
        const a = e.target.closest('a[href="/login"], a[href="/signup"]');
        if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        const s = session();
        if (!s) return;
        e.preventDefault();
        const signup = a.getAttribute('href') === '/signup';
        const ok = await confirmDialog({
            title: 'Log out?',
            message: `You are logged in as @${s.username}. Log out to ${signup ? 'register a new account' : 'log in with a different account'}?`,
            confirmLabel: 'Log out',
            danger: true,
        });
        if (!ok) return;
        await logout(s.token);
        location.href = a.href;
    });
}

export function startFooter(footer) {
    guardAuthLinks(footer);

    // mobile accordion (CSS only collapses once this class is on, so no-JS visitors see every link)
    footer.classList.add('is-acc');
    footer.querySelectorAll('.f-sec').forEach((sec) => {
        const btn = sec.querySelector('.f-btn');
        btn.addEventListener('click', () => {
            const open = !sec.classList.contains('open');
            sec.classList.toggle('open', open);
            btn.setAttribute('aria-expanded', open ? 'true' : 'false');
        });
    });

    const box = footer.querySelector('.f-mark');
    const canvas = footer.querySelector('#footer-mark');
    if (box && canvas) {
        try {
            new Wordmark(box, canvas);
        } catch (err) {
            console.warn('Footer wordmark unavailable.', err);
        }
    }
}