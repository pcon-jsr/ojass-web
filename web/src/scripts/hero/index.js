// Starts the hero: pointer tracking, the particle title and the WebGL water scene.
import { readTheme } from '../theme.js';
import { TitleParticles } from './particles.js';
import { WaterScene } from './water.js';

export function startHero(hero) {
    const theme = readTheme();

    // pointer position shared by both effects
    const pointer = { x: -9999, y: -9999, active: false };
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

    const title = new TitleParticles(hero, document.getElementById('title-fx'), pointer, theme.ramp);

    let water = null;
    try {
        water = new WaterScene(hero, document.getElementById('scene'), title.canvas, pointer);
        water.setColors(theme);
    } catch (err) {
        console.warn('WebGL water unavailable; showing the CSS fallback.', err);
    }

    (function loop() {
        title.update();
        if (water) water.update();
        requestAnimationFrame(loop);
    })();
}
