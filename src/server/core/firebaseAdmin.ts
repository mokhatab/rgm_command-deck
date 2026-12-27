import fs from 'node:fs';
import path from 'node:path';
import { applicationDefault, getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import type { DbAdapter } from './dbTypes';

interface FirebaseAppletConfig {
  apiKey: string;
  appId: string;
  authDomain: string;
  messagingSenderId: string;
  projectId: string;
  projectNumber: string;
  storageBucket: string;
  firestoreDatabaseId: string;
}

let cachedConfig: FirebaseAppletConfig | null = null;

export function loadFirebaseConfig(): FirebaseAppletConfig {
  if (cachedConfig) return cachedConfig;
  const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  const raw = fs.readFileSync(cfgPath, 'utf8');
  cachedConfig = JSON.parse(raw) as FirebaseAppletConfig;
  return cachedConfig;
}

let cachedAdmin: {
  app: ReturnType<typeof initializeApp>;
  auth: ReturnType<typeof getAuth>;
  firestore: DbAdapter;
  config: FirebaseAppletConfig;
} | null = null;

export function getFirebaseAdmin() {
  if (cachedAdmin) return cachedAdmin;
  const cfg = loadFirebaseConfig();
  const app = getApps().length
    ? getApp()
    : initializeApp({
        credential: applicationDefault(),
        projectId: cfg.projectId,
      });
  const auth = getAuth(app);
  const rawFirestore = getFirestore(app, cfg.firestoreDatabaseId);
  rawFirestore.settings({ ignoreUndefinedProperties: true });
  cachedAdmin = {
    app,
    auth,
    firestore: rawFirestore as unknown as DbAdapter,
    config: cfg,
  };
  return cachedAdmin;
}
