import { defineConfig } from 'astro/config';

// In production Caddy serves /events/<slug> from /event/index.html (see Caddyfile).
// This does the same thing for `npm run dev`.
const eventPages = {
    name: 'event-pages',
    configureServer(server) {
        server.middlewares.use((req, _res, next) => {
            if (/^\/events\/[^/?]+\/?(\?.*)?$/.test(req.url)) req.url = '/event/';
            next();
        });
    },
};

export default defineConfig({
    output: 'static',
    server: { port: 4322 },   // the admin panel uses 4321
    vite: {
        plugins: [eventPages],
        server: {
            proxy: {
                '/api': {
                    target: process.env.API_TARGET || 'http://localhost:8000',
                    changeOrigin: true,
                    rewrite: path => path.replace(/^\/api/, ''),
                },
                '/files': {
                    target: process.env.FILES_TARGET || 'https://localhost',
                    changeOrigin: true,
                    secure: false,
                },
            },
        },
    },
});
