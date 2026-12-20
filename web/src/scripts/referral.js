// A campus ambassador's referral code travels with the visitor: ?ref=CODE on the signup link,
// then inside the emailed link, then into the signup form. sessionStorage covers moving between pages.
const KEY = 'ojass.ref';

export const cleanCode = value => String(value || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 20);

export function referralCode() {
    const fromUrl = cleanCode(new URLSearchParams(location.search).get('ref'));
    try {
        if (fromUrl) sessionStorage.setItem(KEY, fromUrl);
        return fromUrl || cleanCode(sessionStorage.getItem(KEY));
    }
    catch {
        return fromUrl;
    }
}
