/* ==========================================================================
   particles.js — "Ember Dust" particle title
   The text is drawn once to an offscreen canvas, sampled into particles, and
   each particle springs back to its home spot. The cursor scatters them;
   colour = how far a particle has been pushed (the --ramp-* colours in global.css).
   ========================================================================== */
// ---- Settings ----------------------------------------------------------
const FONT = 'Ngetic, Georgia, serif'; // first installed font wins
const LINES = [
    { text: 'Eternal Epoch', size: 1, cy: 0.48, align: 'center' },
    { text: 'OJASS 2k27', size: 0.26, cy: 0.585, align: 'right' }, // right edge of the title
];
const TITLE_WIDTH = 0.66; // title width as a fraction of the hero (wide screens)
const NARROW_WIDTH = 0.86; // widest line as a fraction of the hero (phones / portrait), title is stacked on 2 lines
const NARROW_SUB = 0.42; // "OJASS 2k27" size relative to the title on narrow screens (bigger so it stays readable)
const NARROW_MAX_H = 0.18; // stacked font size never exceeds this fraction of the hero height
const SAMPLE_STEP = 2; // px between particles (device px = step * dpr)
const PUSH_RADIUS = 0.75; // x font size
const SPRING = 0.012,
    DAMPING = 0.9;
const LEVELS = 16; // colour buckets (keeps fillStyle changes low)

const colour = (RAMP, i) => {
    // bucket index -> rgb string along RAMP
    const u = (i / (LEVELS - 1)) * (RAMP.length - 1);
    const k = Math.min(RAMP.length - 2, u | 0),
        m = u - k,
        a = RAMP[k],
        b = RAMP[k + 1];
    return `rgb(${(a[0] + (b[0] - a[0]) * m) | 0},${(a[1] + (b[1] - a[1]) * m) | 0},${(a[2] + (b[2] - a[2]) * m) | 0})`;
};

class TitleParticles {
    constructor(hero, canvas, pointer, ramp) {
        this.ramp = ramp; // [[r,g,b] x4] from the theme
        this.hero = hero;
        this.canvas = canvas;
        this.ctx = canvas.getContext('2d');
        this.pointer = pointer;
        this.particles = [];
        this.dpr = 1;
        this.build = this.build.bind(this);

        const fonts = document.fonts
            ? Promise.all(['Ngetic'].map((f) => document.fonts.load(`100px ${f}`)))
            : Promise.resolve();
        fonts.then(this.build);
        addEventListener('resize', () => {
            clearTimeout(this._t);
            this._t = setTimeout(() => {
                const w = this.hero.clientWidth,
                    h = this.hero.clientHeight;
                if (w === this._w && Math.abs(h - this._h) < 80) return; // URL bar moved, nothing to redo
                this.build();
            }, 200);
        });
    }

    /** Draw the text offscreen and turn every opaque sample into a particle. */
    build() {
        const dpr = (this.dpr = Math.min(devicePixelRatio || 1, 2));
        // whole pixels only: at 110% zoom dpr is 1.1, and a fractional W would break the pixel index below
        const W = (this.canvas.width = Math.round(this.hero.clientWidth * dpr));
        const H = (this.canvas.height = Math.round(this.hero.clientHeight * dpr));

        const off = document.createElement('canvas');
        off.width = W;
        off.height = H;
        const g = off.getContext('2d');
        g.textBaseline = 'middle';

        this._w = this.hero.clientWidth;
        this._h = this.hero.clientHeight;
        const narrow = W / H < 0.95 || this._w < 560; // phones and portrait tablets
        const fit = (text, frac) => {
            g.font = `100px ${FONT}`;
            return (100 * W * frac) / g.measureText(text).width;
        };
        const width = (text, px) => {
            g.font = `${px}px ${FONT}`;
            return g.measureText(text).width;
        };
        const draw = (text, px, x, y, align, stroke = 0.014) => {
            g.font = `${px}px ${FONT}`;
            g.textAlign = align;
            g.fillText(text, x, y);
            g.lineWidth = px * stroke;
            g.lineJoin = 'round';
            g.strokeText(text, x, y); // thickens hairlines so they survive sampling
        };

        let size;
        if (narrow) {
            // "Eternal" over "Epoch", centred as a group; both lines share one font size
            const widest = ['Eternal', 'Epoch'].reduce((a, b) => (a.length >= b.length ? a : b));
            size = Math.min(fit(widest, NARROW_WIDTH), H * NARROW_MAX_H);
            const sub = size * NARROW_SUB,
                gap = size * 0.95,
                drop = size * 0.78, // line 2 -> subtitle
                y1 = H * 0.48 - (gap + drop) / 2;
            const w1 = Math.max(width('Eternal', size), width('Epoch', size));
            draw('Eternal', size, W / 2, y1, 'center');
            draw('Epoch', size, W / 2, y1 + gap, 'center');
            draw(LINES[1].text, sub, W / 2 + w1 / 2, y1 + gap + drop, 'right', 0.04); // thicker outline for the small text
        } else {
            // Fit the main line to TITLE_WIDTH of the hero (never taller than 20% of it)
            size = Math.min(fit(LINES[0].text, TITLE_WIDTH), H * 0.2);
            const right = W / 2 + width(LINES[0].text, size) / 2;
            for (const l of LINES)
                draw(l.text, size * l.size, l.align === 'right' ? right : W / 2, H * l.cy, l.align);
        }
        this.fontSize = size;

        const step = (this.step_ = Math.max(2, Math.round(SAMPLE_STEP * dpr)));
        const data = g.getImageData(0, 0, W, H).data;
        this.particles = [];
        for (let y = 0; y < H; y += step)
            for (let x = 0; x < W; x += step)
                if (data[(y * W + x) * 4 + 3] > 70) this.particles.push({ hx: x, hy: y, x, y, vx: 0, vy: 0 });
    }

    /** Advance the physics one frame and redraw. */
    update() {
        const P = this.particles,
            c = this.ctx,
            ptr = this.pointer;
        if (!P.length) return;
        const r = this.hero.getBoundingClientRect();
        if (r.bottom < 0 || r.top > innerHeight) return;

        const dpr = this.dpr,
            px = (ptr.x - r.left) * dpr,
            py = (ptr.y - r.top) * dpr;
        const R = this.fontSize * PUSH_RADIUS,
            size = Math.ceil(this.step_ * 0.9);
        const buckets = Array.from({ length: LEVELS }, () => []);
        const maxDisp = this.fontSize * 0.7;

        for (const p of P) {
            if (ptr.active) {
                // push away from the cursor
                const dx = p.x - px,
                    dy = p.y - py,
                    d = Math.hypot(dx, dy) || 1;
                if (d < R) {
                    const f = 1 - d / R;
                    p.vx += (dx / d) * f * 3 + (Math.random() - 0.5) * f * 2;
                    p.vy += (dy / d) * f * 3 + (Math.random() - 0.5) * f * 2 - f * 0.7;
                }
            }
            const ox = p.x - p.hx,
                oy = p.y - p.hy; // spring home + damping
            p.vx = (p.vx - ox * SPRING) * DAMPING;
            p.vy = (p.vy - oy * SPRING) * DAMPING;
            p.x += p.vx;
            p.y += p.vy;
            const k = Math.min(1, Math.hypot(ox, oy) / maxDisp);
            buckets[Math.round(k * (LEVELS - 1))].push(p);
        }

        c.clearRect(0, 0, this.canvas.width, this.canvas.height);
        buckets.forEach((list, i) => {
            if (!list.length) return;
            c.fillStyle = colour(this.ramp, i);
            for (const p of list) c.fillRect(p.x, p.y, size, size);
        });
    }
}

export { TitleParticles };