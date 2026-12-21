import { el } from '../format.js';

export function tabButton({ key, label, badge, prefix = '' }) {
    const b = el('button', 'ed-tab');
    b.type = 'button';
    b.id = `${prefix}tab-${key}`;
    b.dataset.tab = key;
    b.setAttribute('role', 'tab');
    b.append(el('span', '', label));
    if (badge) b.append(el('span', 'ed-tab-badge', badge));
    return b;
}

// Show which side still has tabs off-screen (the CSS turns these classes into a fade).
function watchOverflow(list) {
    const update = () => {
        const max = list.scrollWidth - list.clientWidth;
        list.classList.toggle('can-scroll-left', list.scrollLeft > 4);
        list.classList.toggle('can-scroll-right', max > 4 && list.scrollLeft < max - 4);
    };
    list.addEventListener('scroll', update, { passive: true });
    new ResizeObserver(update).observe(list); // also fires when the list is first shown or the phone is rotated
    update();
}

// Scroll the row so the selected tab sits in the middle (the browser clamps it at either end).
function centreTab(list, tab, smooth) {
    if (list.scrollWidth <= list.clientWidth) return;
    list.scrollTo({ left: tab.offsetLeft - (list.clientWidth - tab.offsetWidth) / 2, behavior: smooth ? 'smooth' : 'auto' });
}

export function initTabs(list, active, onSelect) {
    const all = () => [...list.querySelectorAll('[role="tab"]')];
    const shown = () => all().filter(t => !t.hidden);

    function activate(key, { focus = false, user = false } = {}) {
        const target = shown().find(t => t.dataset.tab === key) ?? shown()[0];
        if (!target) return;
        for (const t of all()) {
            const on = t === target;
            t.setAttribute('aria-selected', String(on));
            t.tabIndex = on ? 0 : -1;
        }
        if (focus) target.focus({ preventScroll: true });
        centreTab(list, target, user);
        onSelect(target.dataset.tab, { user });
    }

    list.addEventListener('click', e => {
        const t = e.target.closest('[role="tab"]');
        if (t && list.contains(t)) activate(t.dataset.tab, { user: true });
    });

    list.addEventListener('keydown', e => {
        const tabs = shown();
        const i = tabs.indexOf(document.activeElement);
        if (i < 0) return;
        const next = { ArrowRight: (i + 1) % tabs.length, ArrowLeft: (i - 1 + tabs.length) % tabs.length, Home: 0, End: tabs.length - 1 }[e.key];
        if (next === undefined) return;
        e.preventDefault();
        activate(tabs[next].dataset.tab, { focus: true, user: true });
    });

    watchOverflow(list);
    activate(active);
    requestAnimationFrame(() => centreTab(list, shown().find(t => t.getAttribute('aria-selected') === 'true') ?? shown()[0], false)); // once laid out
    return { activate };
}