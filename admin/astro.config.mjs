import { defineConfig } from 'astro/config';

export default defineConfig({
    output: 'static',
    vite: {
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
