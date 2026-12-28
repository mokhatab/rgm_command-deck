const fs = require('node:fs');
const path = require('node:path');
const { getFirebaseAdmin } = require('./dist-server/server/core/firebaseAdmin');
const { createApiApp } = require('./dist-server/server/app');

const port = parseInt(process.env.PORT || '8080', 10);
const host = process.env.K_SERVICE ? '0.0.0.0' : '127.0.0.1';

async function createNextHandler() {
  const standaloneDir = path.join(__dirname, '.next', 'standalone');
  const standaloneNextPath = path.join(standaloneDir, 'node_modules', 'next');

  if (process.env.NEXT_DEV !== '1' && fs.existsSync(standaloneNextPath)) {
    process.env.NODE_ENV = 'production';
    const reqFilesPath = path.join(standaloneDir, '.next', 'required-server-files.json');
    const reqFiles = JSON.parse(fs.readFileSync(reqFilesPath, 'utf8'));
    process.env.__NEXT_PRIVATE_STANDALONE_CONFIG = JSON.stringify(reqFiles.config);
    const next = require(standaloneNextPath);
    const nextApp = next({
      dev: false,
      dir: standaloneDir,
      conf: reqFiles.config,
      hostname: host,
      port,
    });
    await nextApp.prepare();
    return nextApp.getRequestHandler();
  }

  const next = require('next');
  const nextApp = next({ dev: process.env.NODE_ENV !== 'production', hostname: host, port });
  await nextApp.prepare();
  return nextApp.getRequestHandler();
}

async function main() {
  const { auth, firestore } = getFirebaseAdmin();
  const handle = await createNextHandler();

  const app = createApiApp({
    db: firestore,
    verifyIdToken: async (token) => {
      const decoded = await auth.verifyIdToken(token);
      return {
        uid: decoded.uid,
        email: decoded.email,
        name: decoded.name,
        picture: decoded.picture,
        emailVerified: decoded.email_verified,
        authTime: decoded.auth_time,
      };
    },
  });

  const faviconSvgPath = path.join(__dirname, 'src', 'app', 'icon.svg');
  const faviconBytes = fs.existsSync(faviconSvgPath)
    ? fs.readFileSync(faviconSvgPath)
    : Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#0f172a"/><path d="M18 44V20h12c6 0 9 3 9 8 0 4-2 6-5 7l6 9h-6l-6-8h-4v8H18z" fill="#e5c27b"/></svg>',
        'utf8'
      );

  app.get('/favicon.ico', (_req, res) => {
    res.setHeader('Content-Type', 'image/svg+xml');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.status(200).send(faviconBytes);
  });

  app.all('*', (req, res) => {
    return handle(req, res);
  });

  const server = app.listen(port, host, () => {
    console.log(`RGM Command Deck listening on http://localhost:${port} (bind=${host})`);
  });

  const shutdown = () => {
    server.close(() => process.exit(0));
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch((err) => {
  console.error('Failed to start RGM Command Deck server:', err);
  process.exit(1);
});
