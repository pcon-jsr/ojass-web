import { api } from '../api.js';
import {
    heading,
    table,
    field,
    roles,
    el,
    button,
    actions,
    notice,
    confirmAction,
    modal,
    addButton,
} from '../ui.js';

export async function staffView(root, staff) {
    heading(root, 'Staff management');
    const list = el('div');
    const meta = el('span', { class: 'meta tabular' });
    let all = [];
    let q = '';
    let role = '';

    const search = el('input', { type: 'search', placeholder: 'Search username, role, ID…', 'aria-label': 'Search staff' });
    search.addEventListener('input', () => {
        q = search.value;
        draw();
    });

    const roleSel = el('select', { 'aria-label': 'Filter by role' },
        [['', 'All roles'], ...roles.map(r => [r, r.replaceAll('_', ' ')])].map(([value, text]) => el('option', { value }, text)));
    roleSel.addEventListener('change', () => {
        role = roleSel.value;
        draw();
    });

    async function reload() {
        all = await api('/admin/staff');
        draw();
    }

    function draw() {
        // every word typed must match somewhere (so "event coord" finds EVENT_COORDINATOR)
        const terms = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
        const rows = all.filter(s => {
            if (role && s.role !== role)
                return false;
            const hay = [s.id, s.username, s.role, s.role.replaceAll('_', ' ')].join(' ').toLowerCase();
            return terms.every(t => hay.includes(t));
        });
        meta.textContent = `Showing ${rows.length} of ${all.length}`;
        list.replaceChildren(table(['ID', 'Username', 'Role', 'Actions'], rows.map(s => [
            s.id,
            s.username,
            s.role,
            actions(s.id !== staff.id ? button('Edit role / status', () => {
                modal(`Edit ${s.username}`, [
                    field('role', 'Role', { options: roles, value: s.role }),
                    field('is_active', 'Account status', { options: [['', 'Leave unchanged'], ['true', 'Activate'], ['false', 'Deactivate']] })
                ], 'Save changes', async (d, close) => {
                    if (!confirmAction(`Update staff account ${s.username}?`))
                        return;
                    const body = { role: d.role };
                    if (d.is_active !== '')
                        body.is_active = d.is_active === 'true';
                    await api(`/admin/staff/${s.id}`, { method: 'PATCH', body });
                    close();
                    await reload();
                    notice('Staff updated.');
                });
            }) : null, s.id !== staff.id ? button('Reset password', () => {
                modal(`Reset password for ${s.username}`, [
                    field('password', 'New password', {
                        type: 'password',
                        required: true,
                        maxlength: 128,
                        autocomplete: 'new-password'
                    })
                ], 'Reset password', async (d, close) => {
                    if (!confirmAction(`Reset ${s.username}'s password and revoke their sessions?`))
                        return;
                    await api(`/admin/staff/${s.id}`, { method: 'PATCH', body: d });
                    close();
                    notice('Password reset.');
                });
            }, { danger: true }) : 'Use Account to change your password')
        ]), { empty: all.length ? 'No staff match your search or filter.' : 'No staff yet.' }));
    }

    const add = addButton('Add staff', () => {
        modal('Add staff', [
            field('username', 'Username', {
                required: true,
                pattern: '[a-z0-9_]{3,30}',
                maxlength: 30
            }),
            field('role', 'Role', { options: roles, value: 'VIEWER' }),
            field('password', 'Password', {
                fullWidth: true,
                type: 'password',
                required: true,
                maxlength: 128,
                autocomplete: 'new-password'
            })
        ], 'Create staff', async (d, close) => {
            await api('/admin/staff', { method: 'POST', body: d });
            close();
            await reload();
            notice('Staff created.');
        });
    });

    root.append(
        el('p', { class: 'muted' }, 'The staff API does not return active status. The edit form can set it, but cannot display its current value.'),
        el('section', { class: 'panel flush' }, el('div', { class: 'toolbar' }, el('div', { class: 'toolbar-group' }, search, roleSel, button('Refresh', reload), meta), add), list)
    );
    await reload();
}