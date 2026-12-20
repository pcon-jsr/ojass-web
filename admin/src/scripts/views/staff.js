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
    async function reload() {
        const rows = await api('/admin/staff');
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
        ])));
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
        el('section', { class: 'panel flush' }, el('div', { class: 'toolbar' }, el('div', { class: 'toolbar-group' }, button('Refresh', reload)), add), list)
    );
    await reload();
}