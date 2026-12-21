// Underlined tabs shared by /teams and /account (styles: .ed-tabs / .ed-tab in styles/editorial.css).
//   tabButton({ key, label, badge })   builds one <button role="tab">
//   initTabs(list, active, onSelect)   wires clicks and arrow keys on a [role="tablist"] element
// onSelect(key, { user }) runs for the first tab too; user is true when the person picked it themselves.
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
        if (focus) target.focus();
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

    activate(active);
    return { activate };
}