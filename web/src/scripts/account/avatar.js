// Activation step 1: the profile picture. PUT /me/avatar (PNG, JPEG or WebP, at most 3 MB).
// The server cannot tell whether a face is in the photo, so the candidate confirms it and the desk checks it at the venue.
import { put } from '../api.js';
import { el } from '../format.js';
import { show } from '../form.js';

export const MAX_IMAGE_BYTES = 3 * 1024 * 1024;
const TYPES = ['image/png', 'image/jpeg', 'image/webp'];

export function avatarPicker(me, onSaved) {
    const form = el('form', 'avatar-form');
    const preview = el('div', 'avatar-preview');
    const setPreview = src => {
        preview.replaceChildren();
        if (src) { const img = el('img'); img.src = src; img.alt = 'Your profile picture'; preview.append(img); }
        else preview.append(el('span', 'muted', 'No photo yet'));
    };
    setPreview(me.avatar_url);

    const input = el('input');
    input.type = 'file';
    input.accept = TYPES.join(',');
    input.id = 'avatar-input';
    const label = el('label', 'btn ghost avatar-choose', me.avatar_url ? 'Change photo' : 'Choose photo');
    label.htmlFor = input.id;

    const confirm = el('label', 'avatar-confirm');
    const box = el('input');
    box.type = 'checkbox';
    confirm.append(box, el('span', '', 'My face is clearly visible in this photo.'));
    confirm.hidden = true;

    const save = el('button', 'btn', 'Save photo');
    save.type = 'submit';
    save.hidden = true;
    const out = el('p', 'form-status');
    out.hidden = true;

    let blobUrl = null;
    input.addEventListener('change', () => {
        show(out, '');
        const file = input.files[0];
        if (blobUrl) URL.revokeObjectURL(blobUrl);
        if (!file) return;
        if (!TYPES.includes(file.type)) { input.value = ''; return show(out, 'Use a PNG, JPEG or WebP image.', 'bad'); }
        if (file.size > MAX_IMAGE_BYTES) { input.value = ''; return show(out, 'The image is larger than 3 MB. Pick a smaller one.', 'bad'); }
        blobUrl = URL.createObjectURL(file);
        setPreview(blobUrl);
        box.checked = false;
        confirm.hidden = false;
        save.hidden = false;
    });

    form.addEventListener('submit', async e => {
        e.preventDefault();
        const file = input.files[0];
        if (!file) return;
        if (!box.checked) return show(out, 'Please confirm that your face is clearly visible.', 'bad');
        save.disabled = true;
        show(out, '');
        try {
            const data = new FormData();
            data.append('file', file);
            await put('/me/avatar', data);
            await onSaved();
        }
        catch (err) { show(out, err.message, 'bad'); save.disabled = false; }
    });

    form.append(preview, el('div', 'avatar-side'));
    form.lastChild.append(
        el('p', 'avatar-rule', 'Your photo must show your face.'),
        el('p', 'muted', 'A clear, front-facing photo of just you: no sunglasses, mask, group photos, logos or cartoons. It goes on your ticket and the desk compares it with you at check-in.'),
        el('p', 'muted', 'PNG, JPEG or WebP, up to 3 MB.'),
        input, label, confirm, save, out,
    );
    return form;
}
