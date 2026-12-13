import { api } from '../api.js';
import {
    heading,
    section,
    table,
    field,
    form,
    roles,
    el,
    button,
    actions,
    notice,
    confirmAction,
} from '../ui.js';

export async function staffView(root, staff) {
    heading(root, 'Staff management');
    const list = el('div'), edit = el('div');
    async function reload() {
        const rows = await api('/admin/staff');
        list.replaceChildren(table(['ID', 'Username', 'Role', 'Actions'], rows.map(s => [
            s.id,
            s.username,
            s.role,
            actions(s.id !== staff.id ? button('Edit role / status', () => {
                edit.replaceChildren(section(`Edit ${s.username}`, form([
                    field('role', 'Role', { options: roles, value: s.role }),
                    field('is_active', 'Account status', { options: [['', 'Leave unchanged'], ['true', 'Activate'], ['false', 'Deactivate']] })
                ], 'Save changes', async (d) => {
                    if (!confirmAction(`Update staff account ${s.username}?`))
                        return;
                    const body = { role: d.role };
                    if (d.is_active !== '')
                        body.is_active = d.is_active === 'true';
                    await api(`/admin/staff/${s.id}`, { method: 'PATCH', body });
                    edit.replaceChildren();
                    await reload();
                    notice('Staff updated.');
                }, { onCancel: () => edit.replaceChildren() })));
                edit.scrollIntoView();
            }) : null, s.id !== staff.id ? button('Reset password', () => {
                edit.replaceChildren(section(`Reset password for ${s.username}`, form([
                    field('password', 'New password', {
                        type: 'password',
                        required: true,
                        maxlength: 128,
                        autocomplete: 'new-password'
                    })
                ], 'Reset password', async (d) => {
                    if (!confirmAction(`Reset ${s.username}'s password and revoke their sessions?`))
                        return;
                    await api(`/admin/staff/${s.id}`, { method: 'PATCH', body: d });
                    edit.replaceChildren();
                    notice('Password reset.');
                }, { onCancel: () => edit.replaceChildren() })));
                edit.scrollIntoView();
            }, { danger: true }) : 'Use Account to change your password')
        ])));
    }
    root.append(section('Create staff', form([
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
    ], 'Create staff', async (d, f) => {
        await api('/admin/staff', { method: 'POST', body: d });
        f.reset();
        await reload();
        notice('Staff created.');
    })), el('p', { class: 'muted' }, 'The staff API does not return active status. The edit form can set it, but cannot display its current value.'), edit, section('Staff accounts', button('Refresh', reload), list));
    await reload();
}
