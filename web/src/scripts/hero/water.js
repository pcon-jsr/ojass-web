/* ==========================================================================
   water.js — plain WebGL host for the full-hero shader (see shader.js)
   One full-screen triangle pair; all drawing happens in the fragment shader.
   Feeds it time, ray rotation, cursor ripples and a small copy of the particle
   title so the water can mirror it. No Three.js: it was ~120 KB gzipped for this.
   ========================================================================== */
import { VERT, FRAG } from './shader.js';

// ---- Layout taken from the SVG (fractions of hero height) ---------------
const SUN_CENTER_Y = 0.736; // sun centre = horizon line
const SUN_RADIUS = 0.483;
const BAND = 0.5; // height of title band that the water can mirror
// ---- Motion ---------------------------------------------------------------
const RAY_DEG_PER_SEC = 2.25; // one full turn every 160 s
const RIPPLES = 6,
    RIPPLE_GAP_MS = 220,
    RIPPLE_LIFE = 220;
const MIN_MOVE_PX = 14; // the cursor must travel this far to make a new ripple

function compile(gl, type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh) || 'shader error');
    return sh;
}

class WaterScene {
    /** quality: { pixelRatio } - lower it on weak devices. Throws if WebGL is unavailable. */
    constructor(hero, canvas, titleCanvas, pointer, quality = {}) {
        this.hero = hero;
        this.titleCanvas = titleCanvas;
        this.pointer = pointer;
        this.maxRatio = quality.pixelRatio || 1.25;
        this.start = performance.now();
        this.frame = 0;
        this.lastRipple = 0;
        this.nextRipple = 0;
        this.lastX = -9999;
        this.lastY = -9999; // where the last ripple was made

        const gl = canvas.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'low-power' });
        if (!gl) throw new Error('WebGL not supported');
        this.gl = gl;

        const prog = gl.createProgram();
        gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, VERT));
        gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, FRAG));
        gl.linkProgram(prog);
        if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) || 'link error');
        gl.useProgram(prog);

        // two triangles covering the screen
        gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
        const aPos = gl.getAttribLocation(prog, 'aPos');
        gl.enableVertexAttribArray(aPos);
        gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

        // Small canvas the particle title is copied into (the shader's mirror texture)
        this.texCanvas = Object.assign(document.createElement('canvas'), { width: 1024, height: 256 });
        this.texCtx = this.texCanvas.getContext('2d');
        this.tex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, this.tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

        // uniform locations, looked up once
        this.loc = {};
        for (const n of ['uRes', 'uT', 'uHz', 'uRot', 'uR', 'uC', 'uBand', 'uTexOn', 'uTex', 'uSky0', 'uSky1', 'uSky2', 'uPale', 'uW0', 'uW1', 'uW2'])
            this.loc[n] = gl.getUniformLocation(prog, n);
        this.loc.uRip = gl.getUniformLocation(prog, 'uRip[0]') || gl.getUniformLocation(prog, 'uRip');
        gl.uniform1i(this.loc.uTex, 0);

        this.rip = new Float32Array(RIPPLES * 3); // x, y, age per ripple
        for (let k = 0; k < RIPPLES; k++) this.rip[k * 3 + 2] = -1;
        this.births = new Array(RIPPLES).fill(0);
        this.hz = 0;
        this.band = 1;

        this._onResize = () => {
            clearTimeout(this._t);
            this._t = setTimeout(() => {
                this.resize();
                this.onResize?.();
            }, 200);
        };
        addEventListener('resize', this._onResize);
        this.resize();
    }

    /** Apply theme colours (rgb 0-255 arrays) to the shader. */
    setColors(t) {
        const gl = this.gl,
            set = (name, c) => gl.uniform3f(this.loc[name], c[0] / 255, c[1] / 255, c[2] / 255);
        set('uSky0', t.sky[0]);
        set('uSky1', t.sky[1]);
        set('uSky2', t.sky[2]);
        set('uPale', t.pale);
        set('uW0', t.water[0]);
        set('uW1', t.water[1]);
        set('uW2', t.water[2]);
    }

    resize() {
        const gl = this.gl,
            canvas = gl.canvas;
        const W = this.hero.clientWidth,
            H = this.hero.clientHeight;
        const ratio = Math.min(devicePixelRatio || 1, this.maxRatio);
        canvas.width = Math.round(W * ratio);
        canvas.height = Math.round(H * ratio);
        gl.viewport(0, 0, canvas.width, canvas.height);
        this.size = { W, H };
        this.hz = SUN_CENTER_Y * H;
        this.band = BAND * H;
        gl.uniform2f(this.loc.uRes, W, H);
        gl.uniform1f(this.loc.uHz, this.hz);
        gl.uniform2f(this.loc.uC, W / 2, this.hz);
        gl.uniform1f(this.loc.uR, SUN_RADIUS * H);
        gl.uniform1f(this.loc.uBand, this.band);
    }

    /** Spawn ripples under the cursor and age the existing ones. rect = hero.getBoundingClientRect(). */
    updateRipples(now, r) {
        const p = this.pointer;
        const x = p.x - r.left,
            y = p.y - r.top;
        const moved = Math.hypot(x - this.lastX, y - this.lastY) > MIN_MOVE_PX; // a still cursor makes no ripples
        if (p.active && moved && y > this.hz && y < r.height && now - this.lastRipple > RIPPLE_GAP_MS) {
            this.lastRipple = now;
            this.lastX = x;
            this.lastY = y;
            const k = this.nextRipple++ % RIPPLES;
            this.births[k] = now;
            this.rip[k * 3] = x;
            this.rip[k * 3 + 1] = y;
            this.rip[k * 3 + 2] = 0;
        }
        for (let k = 0; k < RIPPLES; k++) {
            if (!this.births[k]) continue;
            const age = (now - this.births[k]) * 0.06;
            this.rip[k * 3 + 2] = age > RIPPLE_LIFE ? -1 : age;
        }
    }

    /** Copy the band of the particle title that sits above the horizon into the mirror texture. */
    updateTitleTexture() {
        const src = this.titleCanvas,
            gl = this.gl,
            { W } = this.size,
            ss = src.width / W;
        const y0 = this.hz - this.band;
        this.texCtx.clearRect(0, 0, 1024, 256);
        this.texCtx.drawImage(src, 0, y0 * ss, src.width, this.band * ss, 0, 0, 1024, 256);
        gl.bindTexture(gl.TEXTURE_2D, this.tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.texCanvas);
        gl.uniform1f(this.loc.uTexOn, 1);
    }

    /** Draw one frame. animate=false freezes time and rays (reduced motion). */
    update(now, rect, { animate = true, textureEvery = 2 } = {}) {
        const gl = this.gl;
        this.updateRipples(now, rect);
        if (++this.frame % textureEvery === 0 || this.frame === 1) this.updateTitleTexture();
        const t = animate ? (now - this.start) / 1000 : 0;
        gl.uniform1f(this.loc.uT, t);
        gl.uniform1f(this.loc.uRot, t * RAY_DEG_PER_SEC);
        gl.uniform3fv(this.loc.uRip, this.rip);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
    }
}

export { WaterScene };
