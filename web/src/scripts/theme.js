// Reads the theme colours from global.css (6-digit hex custom properties),
// so the WebGL hero always matches the rest of the site.
const hex = v => [1, 3, 5].map(i => parseInt(v.trim().slice(i, i + 2), 16));

export function readTheme() {
    const css = getComputedStyle(document.documentElement);
    const c = name => hex(css.getPropertyValue(name));
    return {
        sky: [c('--sky-top'), c('--sky-mid'), c('--sky-bottom')],
        pale: c('--pale'),
        water: [c('--water-near'), c('--water-mid'), c('--water-far')],
        ramp: [c('--ramp-0'), c('--ramp-1'), c('--ramp-2'), c('--ramp-3')],
    };
}
