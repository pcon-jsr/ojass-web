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
    /** quality: { sampleStep, maxDpr } - coarser and lighter on weak devices. onBuild runs after every (re)build. */
    constructor(hero, canvas, pointer, ramp, quality = {}, onBuild = null) {
        this.ramp = ramp; // [[r,g,b] x4] from the theme
        this.colours = Array.from({ length: LEVELS }, (_, i) => colour(ramp, i)); // built once, not every frame
        this.sampleStep = quality.sampleStep || SAMPLE_STEP;
        this.maxDpr = quality.maxDpr || 2;
        this.onBuild = onBuild;
        this.settled = false; // true once every particle is at rest: update() then costs nothing
        this.hero = hero;
        this.canvas = canvas;
        this.ctx = canvas.getContext('2d');
        this.pointer = pointer;
        this.n = 0; // particle count; the data lives in typed arrays (see build)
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
        const dpr = (this.dpr = Math.min(devicePixelRatio || 1, this.maxDpr));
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

        const step = (this.step_ = Math.max(2, Math.round(this.sampleStep * dpr)));
        const data = g.getImageData(0, 0, W, H).data;
        const xs = [],
            ys = [];
        for (let y = 0; y < H; y += step)
            for (let x = 0; x < W; x += step) if (data[(y * W + x) * 4 + 3] > 70) (xs.push(x), ys.push(y));
        // Typed arrays instead of one object per particle: far less memory and garbage collection
        const n = (this.n = xs.length);
        this.hx = Float32Array.from(xs);
        this.hy = Float32Array.from(ys);
        this.x = Float32Array.from(xs);
        this.y = Float32Array.from(ys);
        this.vx = new Float32Array(n);
        this.vy = new Float32Array(n);
        this.bucket = new Uint8Array(n);
        this.order = new Uint32Array(n);
        this.settled = false;
        this.onBuild?.();
    }

    /** Advance the physics one frame and redraw. rect = hero.getBoundingClientRect(), taken once per frame. */
    update(rect) {
        const n = this.n,
            ptr = this.pointer;
        if (!n) return;

        const dpr = this.dpr,
            px = (ptr.x - rect.left) * dpr,
            py = (ptr.y - rect.top) * dpr;
        const R = this.fontSize * PUSH_RADIUS,
            R2 = R * R;
        // the cursor only matters while it is near the title
        const near = ptr.active && px > -R && px < this.canvas.width + R && py > -R && py < this.canvas.height + R;
        if (this.settled && !near) return; // nothing moves and the canvas already shows it

        const { hx, hy, x, y, vx, vy, bucket } = this;
        const maxDisp = this.fontSize * 0.7,
            top = LEVELS - 1;
        const counts = new Uint32Array(LEVELS);
        let moving = 0;

        for (let i = 0; i < n; i++) {
            if (near) {
                // push away from the cursor (squared distance first: sqrt only for the few particles inside)
                const dx = x[i] - px,
                    dy = y[i] - py,
                    d2 = dx * dx + dy * dy;
                if (d2 < R2) {
                    const d = Math.sqrt(d2) || 1,
                        f = 1 - d / R;
                    vx[i] += (dx / d) * f * 3 + (Math.random() - 0.5) * f * 2;
                    vy[i] += (dy / d) * f * 3 + (Math.random() - 0.5) * f * 2 - f * 0.7;
                }
            }
            const ox = x[i] - hx[i],
                oy = y[i] - hy[i]; // spring home + damping
            vx[i] = (vx[i] - ox * SPRING) * DAMPING;
            vy[i] = (vy[i] - oy * SPRING) * DAMPING;
            x[i] += vx[i];
            y[i] += vy[i];
            if (Math.abs(vx[i]) + Math.abs(vy[i]) + Math.abs(ox) + Math.abs(oy) > 0.05) moving++;
            const k = Math.min(1, Math.sqrt(ox * ox + oy * oy) / maxDisp);
            const b = Math.round(k * top);
            bucket[i] = b;
            counts[b]++;
        }
        this.settled = moving === 0;

        // counting sort: particle indices grouped by colour level (no per-frame arrays of arrays)
        const start = new Uint32Array(LEVELS);
        for (let b = 1; b < LEVELS; b++) start[b] = start[b - 1] + counts[b - 1];
        const order = this.order;
        for (let i = 0; i < n; i++) order[start[bucket[i]]++] = i;

        const c = this.ctx,
            size = Math.ceil(this.step_ * 0.9);
        c.clearRect(0, 0, this.canvas.width, this.canvas.height);
        let at = 0;
        for (let b = 0; b < LEVELS; b++) {
            if (!counts[b]) continue;
            c.fillStyle = this.colours[b];
            for (const end = at + counts[b]; at < end; at++) c.fillRect(x[order[at]], y[order[at]], size, size);
        }
    }
}

export { TitleParticles };