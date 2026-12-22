import { defineConfig, type Plugin } from 'vite';
import { resolve } from 'node:path';
import { BOOT_MARKUP } from './src/loader';

/** Writes the boot screen into game.html, so it is there from the first paint. */
const bootScreen = (): Plugin => ({
  name: 'atlas-boot-screen',
  transformIndexHtml: (html) => html.replace('<!--boot-markup-->', BOOT_MARKUP),
});

// Two pages: the marketing site at "/" (index.html) and the game at "/game"
// (game.html; Vite's dev and preview servers map "/game" to it, as do most
// static hosts with "pretty URLs").
export default defineConfig({
  plugins: [bootScreen()],
  server: {
    port: 5173,
    open: false,
  },
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        game: resolve(__dirname, 'game.html'),
      },
    },
  },
});
