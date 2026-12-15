/* ==========================================================================
   water-scene.js — Three.js host for the full-hero shader (see shaders.js)
   One flat quad; all drawing happens in the fragment shader. Feeds it time,
   ray rotation, cursor ripples and a small copy of the particle title so the
   water can mirror it.
   ========================================================================== */
import * as THREE from 'three';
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

class WaterScene {
    constructor(hero, canvas, titleCanvas, pointer) {
        this.hero = hero;
        this.titleCanvas = titleCanvas;
        this.pointer = pointer;
        this.start = performance.now();
        this.frame = 0;
        this.lastRipple = 0;
        this.nextRipple = 0;
        this.lastX = -9999;
        this.lastY = -9999; // where the last ripple was made

        this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'low-power' });
        this.scene = new THREE.Scene();
        this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

        // Small canvas the particle title is copied into (the shader's mirror texture)
        this.texCanvas = Object.assign(document.createElement('canvas'), { width: 1024, height: 256 });
        this.texCtx = this.texCanvas.getContext('2d');
        const tex = new THREE.CanvasTexture(this.texCanvas);
        tex.flipY = false;
        tex.generateMipmaps = false;
        tex.minFilter = tex.magFilter = THREE.LinearFilter;
        tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
        this.tex = tex;

        this.ripples = Array.from({ length: RIPPLES }, () => new THREE.Vector3(0, 0, -1));
        this.births = new Array(RIPPLES).fill(0);

        this.u = {
            uRes: { value: new THREE.Vector2(1, 1) },
            uT: { value: 0 },
            uHz: { value: 0 },
            uRot: { value: 0 },
            uR: { value: 1 },
            uC: { value: new THREE.Vector2() },
            uBand: { value: 1 },
            uTexOn: { value: 0 },
            uTex: { value: tex },
            uRip: { value: this.ripples },
            uSky0: { value: new THREE.Vector3() },
            uSky1: { value: new THREE.Vector3() },
            uSky2: { value: new THREE.Vector3() },
            uPale: { value: new THREE.Vector3() },
            uW0: { value: new THREE.Vector3() },
            uW1: { value: new THREE.Vector3() },
            uW2: { value: new THREE.Vector3() },
        };
        this.scene.add(
            new THREE.Mesh(
                new THREE.PlaneGeometry(2, 2),
                new THREE.ShaderMaterial({
                    uniforms: this.u,
                    vertexShader: VERT,
                    fragmentShader: FRAG,
                    depthTest: false,
                }),
            ),
        );

        this.resize = this.resize.bind(this);
        this.resize();
        addEventListener('resize', () => {
            clearTimeout(this._t);
            this._t = setTimeout(this.resize, 200);
        });
    }

    /** Apply theme colours (rgb 0-255 arrays) to the shader. */
    setColors(t) {
        const set = (u, c) => u.value.set(c[0] / 255, c[1] / 255, c[2] / 255);
        set(this.u.uSky0, t.sky[0]);
        set(this.u.uSky1, t.sky[1]);
        set(this.u.uSky2, t.sky[2]);
        set(this.u.uPale, t.pale);
        set(this.u.uW0, t.water[0]);
        set(this.u.uW1, t.water[1]);
        set(this.u.uW2, t.water[2]);
    }

    resize() {
        const W = this.hero.clientWidth,
            H = this.hero.clientHeight;
        this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.25));
        this.renderer.setSize(W, H, false);
        this.size = { W, H };
        this.u.uRes.value.set(W, H);
        this.u.uHz.value = SUN_CENTER_Y * H;
        this.u.uC.value.set(W / 2, SUN_CENTER_Y * H);
        this.u.uR.value = SUN_RADIUS * H;
        this.u.uBand.value = BAND * H;
    }

    /** Spawn ripples under the cursor and age the existing ones. */
    updateRipples(now) {
        const p = this.pointer,
            r = this.hero.getBoundingClientRect();
        const x = p.x - r.left,
            y = p.y - r.top;
        const moved = Math.hypot(x - this.lastX, y - this.lastY) > MIN_MOVE_PX; // a still cursor makes no ripples
        if (
            p.active &&
            moved &&
            y > this.u.uHz.value &&
            y < r.height &&
            now - this.lastRipple > RIPPLE_GAP_MS
        ) {
            this.lastRipple = now;
            this.lastX = x;
            this.lastY = y;
            const k = this.nextRipple++ % RIPPLES;
            this.births[k] = now;
            this.ripples[k].set(x, y, 0);
        }
        this.ripples.forEach((v, k) => {
            if (!this.births[k]) return;
            const age = (now - this.births[k]) * 0.06;
            v.z = age > RIPPLE_LIFE ? -1 : age;
        });
    }

    /** Copy the band of the particle title that sits above the horizon. */
    updateTitleTexture() {
        const src = this.titleCanvas,
            { W } = this.size,
            ss = src.width / W;
        const band = this.u.uBand.value,
            y0 = this.u.uHz.value - band;
        this.texCtx.clearRect(0, 0, 1024, 256);
        this.texCtx.drawImage(src, 0, y0 * ss, src.width, band * ss, 0, 0, 1024, 256);
        this.tex.needsUpdate = true;
        this.u.uTexOn.value = 1;
    }

    update() {
        const r = this.hero.getBoundingClientRect();
        if (r.bottom < 0 || r.top > innerHeight) return;
        const now = performance.now(),
            t = (now - this.start) / 1000;
        this.updateRipples(now);
        if (++this.frame % 2 === 0) this.updateTitleTexture();
        this.u.uT.value = t;
        this.u.uRot.value = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : t * RAY_DEG_PER_SEC;
        this.renderer.render(this.scene, this.camera);
    }
}

export { WaterScene };
