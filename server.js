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
