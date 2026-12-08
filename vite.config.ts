import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';

/**
 * Completa la dirección del sitio en las etiquetas de vista previa (Open Graph),
 * que necesitan links absolutos. En Vercel sale del dominio de producción;
 * también se puede fijar con SITE_URL. Si no hay ninguno, quedan links relativos.
 */
const siteUrlPlugin = (): Plugin => {
  const productionHost = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  const siteUrl = (process.env.SITE_URL || (productionHost ? `https://${productionHost}` : '')).replace(/\/+$/, '');

  return {
    name: 'mini-milagros-site-url',
    transformIndexHtml: (html) => html.replaceAll('__SITE_URL__', siteUrl),
  };
};

/**
 * Librerías en archivos propios: cambian poco, así el navegador las reutiliza entre publicaciones.
 * De Firebase va solo lo que usa la parte pública (app + Firestore): Auth y Storage quedan con el panel.
 */
const VENDOR_CHUNKS: Array<[chunk: string, paths: string[]]> = [
  ['react', [
    '/node_modules/react/',
    '/node_modules/react-dom/',
    '/node_modules/react-router/',
    '/node_modules/react-router-dom/',
    '/node_modules/scheduler/',
  ]],
  ['firebase', [
    '/node_modules/firebase/app/',
    '/node_modules/firebase/firestore/',
    '/node_modules/@firebase/app/',
    '/node_modules/@firebase/component/',
    '/node_modules/@firebase/firestore/',
    '/node_modules/@firebase/logger/',
    '/node_modules/@firebase/util/',
    '/node_modules/@firebase/webchannel-wrapper/',
    '/node_modules/idb/',
  ]],
  ['date-fns', ['/node_modules/date-fns/']],
];

const getVendorChunk = (id: string) => {
  // En Windows las rutas pueden venir con barras invertidas.
  const normalizedId = id.split(path.sep).join('/');
  return VENDOR_CHUNKS.find(([, fragments]) => fragments.some((fragment) => normalizedId.includes(fragment)))?.[0];
};

export default defineConfig({
  plugins: [react(), tailwindcss(), siteUrlPlugin()],
  build: {
    // Firestore solo ya pesa unos 450 kB; el aviso por defecto (500 kB) no aporta.
    chunkSizeWarningLimit: 700,
    rollupOptions: {
      output: {
        manualChunks: getVendorChunk,
      },
    },
  },
});
