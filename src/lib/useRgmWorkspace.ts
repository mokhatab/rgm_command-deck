'use client';

import type { User } from 'firebase/auth';
import { onAuthStateChanged } from 'firebase/auth';
import { doc, onSnapshot, setDoc, type Unsubscribe } from 'firebase/firestore';
import { useCallback, useEffect, useRef, useState } from 'react';
import { apiRequest } from './apiClient';
import { OperationType, auth, db, handleFirestoreError } from './firebaseClient';
import type {
  AuditLog,
  Channel,
  ChannelRestrictionRequest,
  ConflictCase,
  CurrencyCode,
  FxRate,
  ImportBatch,
  ImportQuarantineRow,
  LeadAccount,
  LocaleCode,
  MailNotificationLog,
  MailSyncConfigPublic,
  MarketPlaybook,
  Membership,
  Pipeline,
  Property,
  PropertyCommandSummary,
  RatePlan,
  RolePackage,
  RolePermissions,
  Tenant,
  WorkflowRun,
  WorkflowStepLog,
} from '@/shared/types';

export interface WorkspaceResponse {
  initialized: boolean;
  tenant?: Tenant;
  membership?: Membership;
  effectivePermissions?: RolePermissions;
  rolePackages?: RolePackage[];
  memberships?: Membership[];
  mailSyncConfig?: MailSyncConfigPublic;
  mailNotifications?: MailNotificationLog[];
  mfaEnrolled?: boolean;
  properties?: Property[];
  fxRates?: FxRate[];
  channels?: Channel[];
  pipelines?: Pipeline[];
  ratePlans?: RatePlan[];
  conflicts?: ConflictCase[];
  restrictionRequests?: ChannelRestrictionRequest[];
  playbooks?: MarketPlaybook[];
  workflowRuns?: WorkflowRun[];
  workflowStepLogs?: WorkflowStepLog[];
  leads?: LeadAccount[];
  importBatches?: ImportBatch[];
  quarantineRows?: ImportQuarantineRow[];
  auditLogs?: AuditLog[];
}

export function useRgmWorkspace() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [locale, setLocale] = useState<LocaleCode>('en');
  const [reportingCurrency, setReportingCurrency] = useState<CurrencyCode>('EGP');
  const latestPrefsRef = useRef<{ locale: LocaleCode; reportingCurrency: CurrencyCode }>({
    locale: 'en',
    reportingCurrency: 'EGP',
  });
  const [selectedPropertyId, setSelectedPropertyId] = useState<string>('');
  const [workspace, setWorkspace] = useState<WorkspaceResponse | null>(null);
  const [summaries, setSummaries] = useState<PropertyCommandSummary[]>([]);
  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);

  useEffect(() => {
    latestPrefsRef.current = { locale, reportingCurrency };
  }, [locale, reportingCurrency]);

  const loadWorkspaceAndReport = useCallback(async (currencyOverride?: CurrencyCode) => {
    if (!auth.currentUser) return;
    const cur = currencyOverride || latestPrefsRef.current.reportingCurrency;
    setLoadingWorkspace(true);
    setWorkspaceError(null);
    try {
      const ws = await apiRequest<WorkspaceResponse>('/api/v1/workspace');
      setWorkspace(ws);
      if (ws.initialized && ws.tenant) {
        const rep = await apiRequest<{ reportingCurrency: CurrencyCode; properties: PropertyCommandSummary[] }>(
          `/api/v1/reports/rgm-command-center?currency=${cur}`,
          { tenantId: ws.tenant.id }
        );
        setSummaries(rep.properties);
        setSelectedPropertyId((prev) =>
          prev && rep.properties.some((p) => p.property.id === prev)
            ? prev
            : rep.properties[0]?.property.id || ''
        );
      } else {
        setSummaries([]);
      }
    } catch (err) {
      setWorkspaceError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingWorkspace(false);
    }
  }, []);

  useEffect(() => {
    let unsubUserDoc: Unsubscribe | null = null;

    const cleanupListeners = () => {
      unsubUserDoc?.();
      unsubUserDoc = null;
    };

    const unsubAuth = onAuthStateChanged(auth, async (nextUser) => {
      cleanupListeners();
      setUser(nextUser);
      setAuthReady(true);

      if (!nextUser) {
        setWorkspace(null);
        setSummaries([]);
        setWorkspaceError(null);
        return;
      }

      const userRef = doc(db, 'users', nextUser.uid);
      unsubUserDoc = onSnapshot(
        userRef,
        (snap) => {
          const data = snap.data();
          if (data) {
            if (data.preferredLocale === 'en' || data.preferredLocale === 'ar') {
              setLocale(data.preferredLocale);
            }
            if (
              data.preferredCurrency === 'EGP' ||
              data.preferredCurrency === 'USD' ||
              data.preferredCurrency === 'EUR'
            ) {
              setReportingCurrency(data.preferredCurrency);
            }
          } else {
            const { locale: chosenLocale, reportingCurrency: chosenCurrency } = latestPrefsRef.current;
            setDoc(
              userRef,
              {
                uid: nextUser.uid,
                displayName: nextUser.displayName || 'Commercial Director',
                photoURL: nextUser.photoURL || '',
                preferredLocale: chosenLocale,
                preferredCurrency: chosenCurrency,
                updatedAt: new Date().toISOString(),
              },
              { merge: true }
            ).catch((err) => handleFirestoreError(err, OperationType.WRITE, `users/${nextUser.uid}`));
          }
        },
        (err) => handleFirestoreError(err, OperationType.GET, `users/${nextUser.uid}`)
      );

      await loadWorkspaceAndReport();
    });

    return () => {
      cleanupListeners();
      unsubAuth();
    };
  }, [loadWorkspaceAndReport]);

  useEffect(() => {
    if (!user || !workspace?.initialized) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadWorkspaceAndReport();
      }
    }, 20_000);
    return () => window.clearInterval(id);
  }, [user, workspace?.initialized, loadWorkspaceAndReport]);

  const persistUserPrefs = async (nextLocale: LocaleCode, nextCurrency: CurrencyCode) => {
    if (!user) return;
    try {
      await setDoc(
        doc(db, 'users', user.uid),
        {
          uid: user.uid,
          displayName: user.displayName || 'Commercial Director',
          photoURL: user.photoURL || '',
          preferredLocale: nextLocale,
          preferredCurrency: nextCurrency,
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}`);
    }
  };

  return {
    user,
    authReady,
    locale,
    setLocale,
    reportingCurrency,
    setReportingCurrency,
    selectedPropertyId,
    setSelectedPropertyId,
    workspace,
    summaries,
    conflicts: workspace?.conflicts ?? [],
    restrictionRequests: workspace?.restrictionRequests ?? [],
    auditLogs: workspace?.auditLogs ?? [],
    loadingWorkspace,
    workspaceError,
    loadWorkspaceAndReport,
    persistUserPrefs,
  };
}
