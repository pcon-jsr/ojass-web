//   toast({ type: 'success' | 'info' | 'warning' | 'error', title: 'Checked in', message: 'Asha Rao · OJASS2700001' })
// The colours come from the status tokens in styles/global.css (--ok, --info, --warn, --bad), so they follow the theme.
const ICONS = {
    success: '<path d="M7 12.5l3.2 3.2L17 8.8" />',
    info: '<path d="M9.5 17h5M10 20h4M8.4 13.2A5 5 0 1 1 15.6 13c-.9.8-1.3 1.5-1.3 2.4h-4.6c0-.9-.4-1.6-1.3-2.2z" />',
    warning: '<path d="M12 6.5v7M12 17.2v.3" />',
    error: '<path d="M8 8l8 8M16 8l-8 8" />',
};
const NS = 'http://www.w3.org/2000/svg';
const MAX = 3;

function svg(markup, size, stroke) {
    const s = document.createElementNS(NS, 'svg');
    s.setAttribute('viewBox', '0 0 24 24');
    s.setAttribute('width', size); s.setAttribute('height', size);
    s.setAttribute('fill', 'none'); s.setAttribute('stroke', stroke);
    s.setAttribute('stroke-width', '2'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round');
    s.setAttribute('aria-hidden', 'true');
    s.innerHTML = markup;
    return s;
}

function stack() {
    let box = document.getElementById('toasts');
    if (!box) {
        box = document.createElement('div');
        box.id = 'toasts';
        box.setAttribute('aria-live', 'polite');
        document.body.append(box);
    }
    return box;
}

export function toast({ type = 'info', title = '', message = '', duration } = {}) {
    const box = stack();
    while (box.children.length >= MAX) box.firstElementChild.remove();

    const t = document.createElement('div');
    t.className = `toast toast-${type}`;
    t.setAttribute('role', type === 'error' || type === 'warning' ? 'alert' : 'status');

    const icon = document.createElement('span');
    icon.className = 'toast-icon';
    icon.append(svg(ICONS[type] || ICONS.info, 26, '#fff'));

    const text = document.createElement('div');
    text.className = 'toast-text';
    const h = document.createElement('strong'); h.textContent = title;
    const p = document.createElement('span'); p.textContent = message;
    text.append(h);
    if (message) text.append(p);

    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'toast-close';
    close.setAttribute('aria-label', 'Dismiss');
    close.append(svg('<path d="M6 6l12 12M18 6L6 18" />', 18, 'currentColor'));

    t.append(icon, text, close);
    box.append(t);

    let timer;
    const remove = () => { clearTimeout(timer); t.classList.add('leaving'); setTimeout(() => t.remove(), 180); };
    close.addEventListener('click', remove);
    timer = setTimeout(remove, duration ?? (type === 'error' || type === 'warning' ? 6000 : 4000));
    return remove;
}
