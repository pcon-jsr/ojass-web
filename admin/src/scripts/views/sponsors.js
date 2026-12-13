import { api, fileLink } from '../api.js';
import {
    heading,
    section,
    table,
    field,
    form,
    tiers,
    isSuper,
    el,
    button,
    actions,
    notice,
    confirmAction,
    external,
    num,
    date,
} from '../ui.js';

const fields = s => [
    field('name', 'Name', {
        required: true,
        minlength: 2,
        maxlength: 120,
        value: s.name
    }),
    field('tier', 'Tier', { options: tiers, value: s.tier || 'PARTNER' }),
    field('display_order', 'Display order', {
        type: 'number',
        min: 0,
        max: 10000,
        required: true,
        value: s.display_order ?? 0
    }),
    field('is_visible', 'Visible', { options: [['true', 'Yes'], ['false', 'No']], value: String(s.is_visible ?? true) }),
    field('website_url', 'Website', { type: 'url', value: s.website_url }),
];
const body = d => ({
    ...d,
    website_url: d.website_url || null,
    display_order: num(d.display_order),
    is_visible: d.is_visible === 'true'
});

export async function sponsors(root, staff) {
    heading(root, 'Sponsors');
    const list = el('div'), edit = el('div');
    async function reload() {
        const rows = await api('/admin/sponsors');
        list.replaceChildren(table([
            'ID',
            'Logo',
            'Name',
            'Tier',
            'Website',
            'Order',
            'Visible',
            'Created',
            'Actions'
        ], rows.map(s => [
            s.id,
            fileLink(s.logo_url) ? el('img', {
                src: fileLink(s.logo_url),
                class: 'logo',
                alt: `${s.name} logo`
            }) : '—',
            s.name,
            s.tier,
            s.website_url ? external('Website', s.website_url) : '—',
            s.display_order,
            s.is_visible,
            date(s.created_at),
            isSuper(staff) ? actions(button('Edit', () => {
                edit.replaceChildren(section(`Edit ${s.name}`, form(fields(s), 'Save sponsor', async (d) => {
                    await api(`/admin/sponsors/${s.id}`, { method: 'PATCH', body: body(d) });
                    edit.replaceChildren();
                    await reload();
                    notice('Sponsor updated.');
                }, { onCancel: () => edit.replaceChildren() })));
                edit.scrollIntoView();
            }), button('Upload logo', () => {
                edit.replaceChildren(section(`Logo for ${s.name}`, form([
                    field('file', 'PNG, JPG or WebP (max 2 MB)', {
                        type: 'file',
                        required: true,
                        accept: 'image/png,image/jpeg,image/webp'
                    })
                ], 'Upload logo', async (d, f) => {
                    await api(`/admin/sponsors/${s.id}/logo`, { method: 'POST', body: new FormData(f) });
                    edit.replaceChildren();
                    await reload();
                    notice('Logo uploaded.');
                }, { onCancel: () => edit.replaceChildren() })));
                edit.scrollIntoView();
            }), button('Delete', async () => {
                if (!confirmAction(`Delete sponsor ${s.name}?`))
                    return;
                await api(`/admin/sponsors/${s.id}`, { method: 'DELETE' });
                edit.replaceChildren();
                await reload();
                notice('Sponsor deleted.');
            }, { danger: true })) : '—'
        ])));
    }
    if (isSuper(staff))
        root.append(section('Create sponsor', form(fields({}), 'Create sponsor', async (d, f) => {
            await api('/admin/sponsors', { method: 'POST', body: body(d) });
            f.reset();
            await reload();
            notice('Sponsor created.');
        })));
    root.append(edit, section('All sponsors', button('Refresh', reload), list));
    await reload();
}
