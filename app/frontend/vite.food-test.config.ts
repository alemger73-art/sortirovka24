import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react-swc';
import path from 'node:path';
import { splashScreen } from './splash/plugin';
export default defineConfig({ plugins: [react(), splashScreen()], resolve: { alias: { '@': path.resolve(__dirname, 'src') } }, server: { host: '127.0.0.1' } });
