import { el, staffLabel } from './ui.js';

// Search-and-add picker for event coordinators.
//
//   const picker = coordinatorPicker(staffList, event.coordinator_ids);
//   modal('…', [picker.node], …, async (d, close) => { … picker.read() … });
//
// Type part of a name, username, email, phone or ID; click a result (or press Enter) to add it,
// click × on a chip to remove it. Only staff with the EVENT_COORDINATOR role can be added.
// IDs that are already assigned but missing from `staffList` stay selected, so saving never drops them silently.

const MAX_SHOWN = 8;
let counter = 0;

const searchText = s => [staffLabel(s), s.username, s.name, s.full_name, s.email, s.phone, s.mobile, `#${s.id}`, s.id]
    .filter(v => v != null && v !== '')
    .join(' ')
    .toLowerCase();

export function coordinatorPicker(staffList, selected = [], { label = 'Coordinators' } = {}) {
    const uid = `picker-${++counter}`;
    const pool = staffList
        .filter(s => s.role === 'EVENT_COORDINATOR')
        .sort((a, b) => staffLabel(a).localeCompare(staffLabel(b)));
    const byId = new Map(staffList.map(s => [s.id, s]));
    const chosen = new Set(selected);
    let matches = [];
    let active = 0;

    const chips = el('div', { class: 'picker-chips', 'aria-live': 'polite' });
    const count = el('span', { class: 'muted picker-count' });
    const list = el('ul', { class: 'picker-list', role: 'listbox', id: `${uid}-list`, 'aria-label': 'Matching coordinators' });
    const input = el('input', {
        type: 'search',
        placeholder: 'Search coordinators by name, username or email…',
        autocomplete: 'off',
        spellcheck: 'false',
        role: 'combobox',
        'aria-label': 'Search coordinators',
        'aria-expanded': 'true',
        'aria-controls': `${uid}-list`,
        'aria-autocomplete': 'list'
    });

    function chip(id) {
        const s = byId.get(id);
        const name = s ? staffLabel(s) : `#${id}`;
        const remove = el('button', { type: 'button', class: 'chip-x', 'aria-label': `Remove ${name}` }, '×');
        remove.addEventListener('click', () => {
            chosen.delete(id);
            draw();
            input.focus();
        });
        return el('span', { class: 'chip' }, name, s && name !== s.username ? el('span', { class: 'chip-sub' }, `@${s.username}`) : null, remove);
    }

    function option(s, i) {
        const name = staffLabel(s);
        const meta = [name !== s.username ? `@${s.username}` : null, s.email, `#${s.id}`].filter(Boolean).join(' · ');
        const li = el('li', {
            role: 'option',
            id: `${uid}-opt-${i}`,
            class: i === active ? 'picker-option active' : 'picker-option',
            'aria-selected': String(i === active)
        }, el('span', { class: 'picker-name' }, name), el('span', { class: 'picker-meta muted' }, meta));
        // mousedown would steal focus from the search box before the click lands
        li.addEventListener('mousedown', e => e.preventDefault());
        li.addEventListener('click', () => add(s.id));
        li.addEventListener('mousemove', () => {
            if (active !== i) {
                active = i;
                drawList();
            }
        });
        return li;
    }

    function drawList() {
        const terms = input.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
        const available = pool.filter(s => !chosen.has(s.id) && terms.every(t => searchText(s).includes(t)));
        matches = available.slice(0, MAX_SHOWN);
        active = Math.min(active, Math.max(0, matches.length - 1));
        if (!matches.length) {
            const text = !pool.length
                ? 'No staff have the EVENT_COORDINATOR role yet. Add one under Staff.'
                : terms.length ? `No coordinator matches “${input.value.trim()}”.` : 'Every coordinator is already added.';
            list.replaceChildren(el('li', { class: 'picker-empty' }, text));
            input.removeAttribute('aria-activedescendant');
            return;
        }
        list.replaceChildren(...[
            ...matches.map(option),
            available.length > MAX_SHOWN ? el('li', { class: 'picker-more' }, `${available.length - MAX_SHOWN} more. Keep typing to narrow it down.`) : null
        ].filter(Boolean));
        input.setAttribute('aria-activedescendant', `${uid}-opt-${active}`);
        list.querySelector('.active')?.scrollIntoView({ block: 'nearest' });
    }

    function draw() {
        chips.replaceChildren(...(chosen.size ? [...chosen].map(chip) : [el('span', { class: 'muted' }, 'No coordinators selected')]));
        count.textContent = `${chosen.size} selected`;
        drawList();
    }

    function add(id) {
        chosen.add(id);
        input.value = '';
        active = 0;
        draw();
        input.focus();
    }

    input.addEventListener('input', () => {
        active = 0;
        drawList();
    });
    input.addEventListener('keydown', e => {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            if (matches.length) {
                active = (active + (e.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length;
                drawList();
            }
        }
        else if (e.key === 'Enter') {
            // Enter picks the highlighted result; it must never submit the surrounding form
            e.preventDefault();
            if (matches[active])
                add(matches[active].id);
        }
    });

    draw();
    return {
        node: el('div', { class: 'form-field full-width picker', role: 'group', 'aria-label': label }, el('span', {}, label), chips, input, list, count),
        read: () => [...chosen]
    };
}
