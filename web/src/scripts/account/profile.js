import { $, el } from '../format.js';

const GENDER = { M: 'Male', F: 'Female', OTHER: 'Other', NA: 'Prefer not to say' };

export function renderProfile(me) {
    const chip = $('profile-chip');
    chip.textContent = me.paid ? 'Activated' : 'Not activated';
    chip.className = `chip ${me.paid ? 'ok' : 'warn'}`;

    const rows = [
        ['Name', me.name], ['Username', `@${me.username}`], ['Email', me.email],
        ['College', me.college], ['Gender', GENDER[me.gender] || me.gender],
        ['Phone', me.phone], ['OJASS ID', me.ojass_id || 'Given after activation'],
    ];
    const dl = el('dl', 'profile-facts');
    for (const [label, value] of rows) {
        if (!value) continue;
        const box = el('div');
        box.append(el('dt', '', label), el('dd', '', value));
        dl.append(box);
    }
    $('profile-body').replaceChildren(dl);
}
