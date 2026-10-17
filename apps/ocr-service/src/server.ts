import './load-env.js';
import { buildApp } from './app.js';
import { loadEnv } from './config.js';

const env = loadEnv();
const app = buildApp({ env });

const shutdown = async () => {
  try {
    await app.close();
  } finally {
    process.exit(0);
  }
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

app
  .listen({ port: env.OCR_PORT, host: env.OCR_HOST })
  .then(() => {
    console.log(
      JSON.stringify({
        level: 'info',
        msg: 'ocr-service listening',
        host: env.OCR_HOST,
        port: env.OCR_PORT,
        engine: env.OCR_ENGINE,
      }),
    );
  })
  .catch((error: unknown) => {
    console.error(
      JSON.stringify({
        level: 'error',
        msg: 'ocr-service failed to start',
        error: error instanceof Error ? error.message : String(error),
      }),
    );
    process.exit(1);
  });
