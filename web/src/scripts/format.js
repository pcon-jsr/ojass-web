// Small helpers shared by the events list and the event page.
export const titleCase = s => s.charAt(0) + s.slice(1).toLowerCase();

const STATUS = {
    OPEN: ['Registrations open', 'ok'],
    ONGOING: ['Happening now', 'warn'],
    CLOSED: ['Registrations closed', 'warn'],
    COMPLETED: ['Completed', ''],
    CANCELLED: ['Cancelled', 'bad'],
};
export const status = s => STATUS[s] || [titleCase(s), ''];

export const teamSize = e =>
    !e.is_team_event ? 'Solo' : e.team_size_min === e.team_size_max
        ? `Team of ${e.team_size_min}` : `Team of ${e.team_size_min}–${e.team_size_max}`;

// Build an element without ever using innerHTML (event text comes from the API).
export function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
}

export function chips(e) {
    const box = el('div', 'chips');
    box.append(el('span', 'chip', e.category));
    const [label, tone] = status(e.status);
    box.append(el('span', `chip ${tone}`.trim(), label));
    return box;
}

export const rupees = paise => `₹${(paise / 100).toLocaleString('en-IN')}`;

export function link(text, href, className = 'btn ghost') {
    const a = el('a', className, text);
    a.href = href;
    return a;
}

export function button(text, className, onClick) {
    const b = el('button', className, text);
    b.type = 'button';
    b.addEventListener('click', onClick);
    return b;
}

export const $ = id => document.getElementById(id);

// h('div', 'class names', child, child, ...): children are nodes or text (text is never parsed as HTML).
// Falsy children are skipped, so  cond && node  works inline.
export function h(tag, className, ...children) {
    const node = el(tag, className);
    for (const c of children.flat()) {
        if (c || c === 0) node.append(c instanceof Node ? c : document.createTextNode(String(c)));
    }
    return node;
}

export const initials = name =>
    name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('') || '?';
