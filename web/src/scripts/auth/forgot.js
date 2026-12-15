import { post } from '../api.js';
import { bind, show } from '../form.js';

bind(document.getElementById('forgot-form'), async ({ email }, out) => {
    const { message } = await post('/auth/forgot-password', { email: email.trim() });
    show(out, message, 'ok');
});
