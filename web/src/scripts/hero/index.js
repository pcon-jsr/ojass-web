// Starts the hero: pointer tracking, the particle title and the WebGL water scene.
//
// Three quality tiers, picked once from the device:
//   static - reduced motion or data saver: draws the scene once, then stops (no loop, no cursor effects)
//   low    - weak phones/laptops: fewer particles, lower resolution, 30 fps
//   high   - everything else
// The animation loop also stops by itself whenever the hero is off-screen or the tab is hidden.
import { readTheme } from '../theme.js';
import { TitleParticles } from './particles.js';
import { WaterScene } from './water.js';

function pickTier() {
    const nav = navigator;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || nav.connection?.saveData) return 'static';
    const weak =
        (nav.hardwareConcurrency || 8) <= 4 ||
        (nav.deviceMemory || 8) <= 4 ||
        (matchMedia('(pointer: coarse)').matches && innerWidth < 700);
    return weak ? 'low' : 'high';
}

const QUALITY = {
    static: { particles: { sampleStep: 2, maxDpr: 2 }, water: { pixelRatio: 1.25 }, frameMs: 0 },
    low: { particles: { sampleStep: 2.5, maxDpr: 1.5 }, water: { pixelRatio: 0.85 }, frameMs: 33 },
    high: { particles: { sampleStep: 2, maxDpr: 2 }, water: { pixelRatio: 1.25 }, frameMs: 0 },
};

export function startHero(hero) {
    const theme = readTheme();
    const tier = pickTier();
    const q = QUALITY[tier];
    const animated = tier !== 'static';

    // pointer position shared by both effects (not tracked at all in the static tier)
    const pointer = { x: -9999, y: -9999, active: false };
    if (animated) {
        const move = (e) => {
            const p = e.touches ? e.touches[0] : e;
            pointer.x = p.clientX;
            pointer.y = p.clientY;
            pointer.active = true;
        };
        const leave = () => {
            pointer.active = false;
        };
        ['pointermove', 'pointerdown', 'touchmove'].forEach((n) => addEventListener(n, move, { passive: true }));
        ['touchend', 'blur'].forEach((n) => addEventListener(n, leave));
        document.addEventListener('mouseleave', leave);
    }

    let wake = () => {};
    const title = new TitleParticles(hero, document.getElementById('title-fx'), pointer, theme.ramp, q.particles, () => wake(6));

    let water = null;
    try {
        water = new WaterScene(hero, document.getElementById('scene'), title.canvas, pointer, q.water);
        water.setColors(theme);
        water.onResize = () => wake(6);
    } catch (err) {
        console.warn('WebGL water unavailable; showing the CSS fallback.', err);
    }

    // ---- the loop -----------------------------------------------------------
    let visible = true,
        raf = 0,
        last = 0,
        budget = animated ? Infinity : 0; // frames left to draw (static tier: only a few after a build/resize)

    function tick(now) {
        raf = 0;
        if (!visible || document.hidden || budget <= 0) return; // stopped: wake() or the observer restarts it
        if (q.frameMs && now - last < q.frameMs - 2) {
            raf = requestAnimationFrame(tick);
            return;
        }
        last = now;
        budget--;
        const rect = hero.getBoundingClientRect();
        title.update(rect);
        water?.update(now, rect, { animate: animated, textureEvery: animated ? 2 : 1 });
        raf = requestAnimationFrame(tick);
    }
    wake = (frames = 1) => {
        budget = animated ? Infinity : Math.max(budget, frames);
        if (!raf && visible && !document.hidden) raf = requestAnimationFrame(tick);
    };

    if (animated) {
        new IntersectionObserver(([e]) => {
            visible = e.isIntersecting;
            if (visible) wake();
        }).observe(hero);
        document.addEventListener('visibilitychange', () => !document.hidden && wake());
    }
    wake(6);
}
