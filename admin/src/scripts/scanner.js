// Camera QR scanner for the check-in desk (works on a phone). Opens a full-screen camera view, reads ticket QR codes
// one after another and hands each to `onCode(text)`, which returns a short message to show ("Checked in: ...").
// Uses the browser's BarcodeDetector when it has one (Chrome / Android), otherwise the jsQR library (iPhone / Safari).
// The camera needs HTTPS (or localhost).
//
// Options: { once: true } closes the scanner after the first code `onCode` accepts (it throws for a bad one, and scanning goes on),
//          { prompt, failText } change the on-screen wording.
export async function openScanner(onCode, { once = false, prompt = 'Point the camera at the QR code on the ticket', failText = 'Could not check in this ticket' } = {}) {
    if (!navigator.mediaDevices?.getUserMedia)
        throw Error('The camera is not available here. Open the admin site over HTTPS.');
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
        .catch(() => { throw Error('Could not open the camera. Allow camera access for this site and try again.'); });

    const detector = 'BarcodeDetector' in window ? new BarcodeDetector({ formats: ['qr_code'] }) : null;
    const jsQR = detector ? null : (await import('jsqr')).default;

    const box = document.createElement('div');
    box.style.cssText = 'position:fixed;inset:0;z-index:1000;background:#000;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:12px;';
    const video = document.createElement('video');
    video.style.cssText = 'width:100%;max-width:520px;max-height:65vh;object-fit:cover;background:#111;';
    video.setAttribute('playsinline', '');
    video.muted = true;
    video.srcObject = stream;
    const status = document.createElement('p');
    status.style.cssText = 'color:#fff;font:600 18px/1.4 system-ui,sans-serif;text-align:center;min-height:50px;margin:0;';
    status.textContent = prompt;
    const close = document.createElement('button');
    close.type = 'button';
    close.textContent = 'Close scanner';
    close.style.cssText = 'padding:12px 28px;font:600 16px system-ui,sans-serif;border:0;background:#fff;color:#000;';
    box.append(video, status, close);
    document.body.append(box);
    await video.play();

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    let open = true, busy = false, lastCode = '', lastAt = 0, finish;
    const closed = new Promise(resolve => {
        finish = () => {
            if (!open) return;
            open = false;
            stream.getTracks().forEach(t => t.stop());
            box.remove();
            resolve();
        };
    });
    close.addEventListener('click', finish);

    const read = async () => {
        if (detector) {
            const [hit] = await detector.detect(video);
            return hit?.rawValue || '';
        }
        canvas.width = video.videoWidth; canvas.height = video.videoHeight;
        ctx.drawImage(video, 0, 0);
        const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
        return jsQR(img.data, img.width, img.height)?.data || '';
    };

    const tick = async () => {
        if (!open) return;
        if (!busy && video.readyState >= 2) {
            try {
                const code = (await read()).trim();
                // the same code is not handled twice within 4 seconds (the ticket is still in front of the camera)
                if (code && (code !== lastCode || Date.now() - lastAt > 4000)) {
                    busy = true; lastCode = code; lastAt = Date.now();
                    status.textContent = 'Checking…';
                    let accepted = false;
                    try { status.textContent = (await onCode(code)) || 'Done'; accepted = true; }
                    catch (err) { status.textContent = err.message || failText; }
                    if (navigator.vibrate) navigator.vibrate(120);
                    if (once && accepted) { finish(); return; }
                    lastAt = Date.now();
                    busy = false;
                }
            } catch { /* a frame that cannot be read: try the next one */ }
        }
        setTimeout(tick, 150);
    };
    tick();

    return closed;
}
