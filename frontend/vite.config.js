import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

async function connect(server) {
  if (!process.env.AWS_PROFILE && !process.env.AWS_ENDPOINT_URL_DYNAMODB && !process.env.AWS_ACCESS_KEY_ID)
    process.env.AWS_PROFILE = 'blanketrun';
  process.env.AWS_REGION ||= 'ap-south-1';
  const path = resolve(server.config.root, '../backend/src/web/api.js');
  const { api } = await import(pathToFileURL(path).href);
  server.middlewares.use('/api', api);
}

export default defineConfig(({ mode }) => {
  const aws = mode === 'aws';
  return {
    resolve: { alias: { './store': resolve(import.meta.dirname, aws ? 'src/store.js' : 'src/demo.js') } },
    build: { outDir: aws ? 'dist-aws' : 'dist' },
    plugins: [react(), aws && { name:'blanketrun-api', configureServer:connect, configurePreviewServer:connect }],
  };
});
