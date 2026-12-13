import { api, el, link, form, notice, go, setToken, state } from '../lib.js';

const password = ['password', 'Password', { type: 'password', minlength: 8 }];
const email = ['email', 'Email', { type: 'email' }];
const param = () => new URLSearchParams(location.search).get('token');
const enter = (data) => {
    setToken(data.token);
    state.me = data.candidate;
    go('/me');
    notice('You are logged in.');
};
const emailPage = (title, path, label) => (root) =>
    root.append(
        el('h1', { class: 'auth' }, title),
        form([email], label, async (d, f) => {
            notice((await api(path, d)).message, 'info');
            f.reset();
        }),
    );

export const login = (root) =>
    root.append(
        el('h1', { class: 'auth' }, 'Log in'),
        form(
            [
                ['identifier', 'Username or email'],
                ['password', 'Password', { type: 'password' }],
            ],
            'Log in',
            async (d) => enter(await api('/auth/login', d)),
        ),
        el(
            'p',
            {},
            link('Create an account', '/signup'),
            ' or ',
            link('reset your password', '/forgot-password'),
        ),
    );
export const signup = emailPage('Create your account', '/auth/signup/start', 'Email me a link');
export const forgot = emailPage('Reset your password', '/auth/forgot-password', 'Email me a link');

// the signup and reset pages only work from the link in the email
const badLink = (root, href) =>
    root.append(
        el('h1', { class: 'auth' }, 'This link is incomplete'),
        el(
            'p',
            {},
            'Open the full link from your email, or ',
            link('ask for a new one', href),
            '.',
        ),
    );

export function complete(root) {
    if (!param()) return badLink(root, '/signup');
    const opt = { required: false };
    root.append(
        el('h1', { class: 'auth' }, 'Finish signing up'),
        form(
            [
                ['name', 'Full name', { minlength: 2 }],
                [
                    'username',
                    'Username',
                    { pattern: '[a-z0-9_]{3,30}', title: '3–30 lowercase letters, digits or _' },
                ],
                password,
                [
                    'gender',
                    'Gender',
                    {},
                    [
                        ['M', 'Male'],
                        ['F', 'Female'],
                        ['OTHER', 'Other'],
                        ['NA', 'Prefer not to say'],
                    ],
                ],
                ['college', 'College (leave empty if you used your @nitjsr.ac.in email)', opt],
                ['phone', 'Phone', { ...opt, type: 'tel' }],
                ['year_of_study', 'Year of study', { ...opt, type: 'number', min: 1, max: 8 }],
                ['city', 'City', opt],
            ],
            'Create account',
            async (d) => enter(await api('/auth/signup/complete', { ...d, token: param() })),
        ),
    );
}
export const reset = (root) => {
    if (!param()) return badLink(root, '/forgot-password');
    root.append(
        el('h1', { class: 'auth' }, 'Choose a new password'),
        form([['new_password', 'New password', password[2]]], 'Save password', async (d) => {
            const out = await api('/auth/reset-password', { ...d, token: param() });
            setToken(null);
            state.me = null;
            go('/login');
            notice(out.message);
        }),
    );
};