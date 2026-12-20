import { api, fileLink } from '../api.js';
import {
    heading,
    table,
    field,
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
    modal,
    addButton,
} from '../ui.js';

const logoField = required => field('file', 'Logo: PNG, JPG or WebP (max 3 MB)', {
    type: 'file',
    required,
    accept: 'image/png,image/jpeg,image/webp'
});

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

// `file` (when present) is sent separately, never in the JSON body
const body = ({ file, ...d }) => ({
    ...d,
    website_url: d.website_url || null,
    display_order: num(d.display_order),
    is_visible: d.is_visible === 'true'
});

const uploadLogo = (id, file) => {
    const fd = new FormData();
    fd.append('file', file);
    return api(`/admin/sponsors/${id}/logo`, { method: 'POST', body: fd });
};

export async function sponsors(root, staff) {
    heading(root, 'Sponsors');
    const list = el('div');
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
                modal(`Edit ${s.name}`, fields(s), 'Save sponsor', async (d, close) => {
                    await api(`/admin/sponsors/${s.id}`, { method: 'PATCH', body: body(d) });
                    close();
                    await reload();
                    notice('Sponsor updated.');
                });
            }), button('Upload logo', () => {
                modal(`Logo for ${s.name}`, [logoField(true)], 'Upload logo', async (d, close, f) => {
                    await api(`/admin/sponsors/${s.id}/logo`, { method: 'POST', body: new FormData(f) });
                    close();
                    await reload();
                    notice('Logo uploaded.');
                });
            }), button('Delete', async () => {
                if (!confirmAction(`Delete sponsor ${s.name}?`))
                    return;
                await api(`/admin/sponsors/${s.id}`, { method: 'DELETE' });
                await reload();
                notice('Sponsor deleted.');
            }, { danger: true })) : '—'
        ])));
    }

    const bar = el('div', { class: 'toolbar' }, el('div', { class: 'toolbar-group' }, button('Refresh', reload)));
    if (isSuper(staff)) {
        const add = addButton('Add sponsor', () => {
            modal('Add sponsor', [...fields({}), logoField(false)], 'Create sponsor', async (d, close) => {
                const created = await api('/admin/sponsors', { method: 'POST', body: body(d) });
                // the logo is optional; an empty file input yields a File with no name
                if (d.file && d.file.name) {
                    try {
                        await uploadLogo(created.id, d.file);
                    }
                    catch (e) {
                        close();
                        await reload();
                        notice(`Sponsor created, but the logo failed: ${e.message}`, true);
                        return;
                    }
                }
                close();
                await reload();
                notice('Sponsor created.');
            });
        });
        bar.append(add);
    }
    root.append(el('section', { class: 'panel flush' }, bar, list));
    await reload();
}