import { defineConfig } from 'astro/config';

// Static site. In production Caddy serves it at ambassador.<domain> and forwards /api/* to the backend
// (see the Caddyfile). `npm run dev` does the same forwarding below.
export default defineConfig({
    output: 'static',
    server: { port: 4323 },   // the website uses 4322, the admin panel 4321
    vite: {
        server: {
            proxy: {
                '/api': {
                    target: process.env.API_TARGET || 'http://localhost:8000',
                    changeOrigin: true,
                    rewrite: path => path.replace(/^\/api/, ''),
                },
            },
        },
    },
});
