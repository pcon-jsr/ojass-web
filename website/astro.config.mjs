import { defineConfig } from 'astro/config';
// dev only: serve the single page for every page URL (Caddy does this in production)
const spa = { name: 'spa', configureServer(s) { s.middlewares.use((req, _res, next) => {
    if (req.headers.accept?.includes('text/html') && !/^\/(api|files|@)/.test(req.url)) req.url = '/';
    next();
}); } };
export default defineConfig({ output: 'static', server: { port: 4322 }, vite: { plugins: [spa], server: { proxy: {
    '/api': { target: process.env.API_TARGET || 'http://localhost:8000', changeOrigin: true, rewrite: p => p.replace(/^\/api/, '') },
    '/files': { target: process.env.FILES_TARGET || 'https://localhost', changeOrigin: true, secure: false },
} } } });
