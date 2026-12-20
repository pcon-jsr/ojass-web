import { $, el } from '../format.js';

const GENDER = { M: 'Male', F: 'Female', OTHER: 'Other', NA: 'Prefer not to say' };

export function renderProfile(me) {
    const chip = $('profile-chip');
    chip.textContent = me.paid ? 'Activated' : 'Not activated';
    chip.className = `ed-tag ${me.paid ? 'ed-tag--yellow' : 'ed-tag--warn'}`;

    const rows = [
        ['Name', me.name], ['Username', `@${me.username}`], ['Email', me.email],
        ['College', me.college], ['Gender', GENDER[me.gender] || me.gender], ['Phone', me.phone],
    ];
    const dl = el('dl', 'ed-facts');
    for (const [label, value] of rows) {
        if (!value) continue;
        const row = el('div');
        row.append(el('dt', '', label), el('dd', '', value));
        dl.append(row);
    }
    $('profile-body').replaceChildren(dl);
}
