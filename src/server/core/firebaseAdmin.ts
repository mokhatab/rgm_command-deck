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

export function getFirebaseAdmin() {
  const cfg = loadFirebaseConfig();
  const app = getApps().length
    ? getApp()
    : initializeApp({
        credential: applicationDefault(),
        projectId: cfg.projectId,
      });
  const auth = getAuth(app);
  const firestore = getFirestore(app, cfg.firestoreDatabaseId);
  return { app, auth, firestore: firestore as unknown as DbAdapter, config: cfg };
}
