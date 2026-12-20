// Small helpers. Elements are built with textContent, never innerHTML (names come from the API).
export const $ = id => document.getElementById(id);

export function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
}

export const rupees = paise => `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

export const day = v => (v ? new Date(v).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');

export const clock = d => d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });

// The public website is this site's address without "ambassador." (https://ambassador.example.org -> https://example.org).
export const mainSite = (path = '/') => location.origin.replace('//ambassador.', '//') + path;
