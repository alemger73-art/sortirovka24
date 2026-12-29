import { readFileSync } from 'fs';
import path from 'path';
import type { Plugin } from 'vite';

/** Puts the launch screen inside index.html: it must be visible before the first request for a style or a script. */
export function splashScreen(): Plugin {
  const read = (file: string) => readFileSync(path.resolve(__dirname, file), 'utf8');
  return {
    name: 's24-splash',
    transformIndexHtml(html) {
      return html.replace('<!-- splash -->', () => {
        const css = read('splash.css').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s*\n\s*/g, '');
        const markup = read('splash.html').replace(/>\s*\n\s*</g, '><').trim();
        const js = read('splash.js').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/ \/\/ .*$/gm, '').replace(/\n\s*/g, '\n').trim();
        return `<style>${css}</style>${markup}<script>${js}</script>`;
      });
    },
  };
}
