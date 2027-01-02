import adapter from '@sveltejs/adapter-static';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';
import tailwindcss from '@tailwindcss/vite';
import { sveltekit } from '@sveltejs/kit/vite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const universeRoot = path.dirname(fileURLToPath(import.meta.url));
const buildDir = path.join(universeRoot, 'build');

export default defineConfig({
  plugins: [
    sveltekit({
      preprocess: vitePreprocess(),
      compilerOptions: {
        warningFilter: (warning) => warning.code !== 'const_tag_deprecated' && warning.code !== 'class_directive_deprecated',
      },
      adapter: adapter({ fallback: 'index.html', precompress: true }),
      paths: { base: process.argv.includes('dev') ? '' : ((process.env.BASE_PATH ?? '') as '' | `/${string}`) },
    }),
    tailwindcss(),
  ],
  server: {
    host: true,
    port: 5174,
    strictPort: true,
    allowedHosts: true,
    watch: { ignored: [buildDir, `${buildDir}/**`] },
    fs: { allow: ['../..'] },
  },
  preview: { port: 5174, strictPort: true },
});
