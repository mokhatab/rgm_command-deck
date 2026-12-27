'use client';

import type { User } from 'firebase/auth';
import { onAuthStateChanged } from 'firebase/auth';
import { collection, doc, onSnapshot, query, setDoc, where, type Unsubscribe } from 'firebase/firestore';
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
  MarketPlaybook,
  Membership,
  Pipeline,
  Property,
  PropertyCommandSummary,
  RatePlan,
  Tenant,
  WorkflowRun,
  WorkflowStepLog,
} from '@/shared/types';

export interface WorkspaceResponse {
  initialized: boolean;
  tenant?: Tenant;
  membership?: Membership;
  memberships?: Membership[];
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
  const [liveConflicts, setLiveConflicts] = useState<ConflictCase[] | null>(null);
  const [liveRestrictions, setLiveRestrictions] = useState<ChannelRestrictionRequest[] | null>(null);
  const [liveAudits, setLiveAudits] = useState<AuditLog[] | null>(null);
  const [loadingWorkspace, setLoadingWorkspace] = useState(false);

  useEffect(() => {
    latestPrefsRef.current = { locale, reportingCurrency };
  }, [locale, reportingCurrency]);

  const loadWorkspaceAndReport = useCallback(
    async (currencyOverride?: CurrencyCode) => {
      if (!auth.currentUser) return;
      const cur = currencyOverride || latestPrefsRef.current.reportingCurrency;
      setLoadingWorkspace(true);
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
        console.error(err);
      } finally {
        setLoadingWorkspace(false);
      }
    },
    []
  );

  useEffect(() => {
    let unsubUserDoc: Unsubscribe | null = null;
    let unsubConflicts: Unsubscribe | null = null;
    let unsubRestrictions: Unsubscribe | null = null;
    let unsubAudits: Unsubscribe | null = null;

    const cleanupListeners = () => {
      unsubUserDoc?.();
      unsubConflicts?.();
      unsubRestrictions?.();
      unsubAudits?.();
      unsubUserDoc = null;
      unsubConflicts = null;
      unsubRestrictions = null;
      unsubAudits = null;
    };

    const unsubAuth = onAuthStateChanged(auth, async (nextUser) => {
      cleanupListeners();
      setUser(nextUser);
      setAuthReady(true);

      if (!nextUser) {
        setWorkspace(null);
        setSummaries([]);
        setLiveConflicts(null);
        setLiveRestrictions(null);
        setLiveAudits(null);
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

      unsubConflicts = onSnapshot(
        query(collection(db, 'conflict_cases'), where('memberUids', 'array-contains', nextUser.uid)),
        (snap) => {
          setLiveConflicts(
            snap.docs
              .map((d) => d.data() as ConflictCase)
              .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
          );
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'conflict_cases')
      );

      unsubRestrictions = onSnapshot(
        query(collection(db, 'channel_restriction_requests'), where('memberUids', 'array-contains', nextUser.uid)),
        (snap) => {
          setLiveRestrictions(snap.docs.map((d) => d.data() as ChannelRestrictionRequest));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'channel_restriction_requests')
      );

      unsubAudits = onSnapshot(
        query(collection(db, 'audit_logs'), where('memberUids', 'array-contains', nextUser.uid)),
        (snap) => {
          setLiveAudits(
            snap.docs
              .map((d) => d.data() as AuditLog)
              .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
          );
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'audit_logs')
      );

      await loadWorkspaceAndReport();
    });

    return () => {
      cleanupListeners();
      unsubAuth();
    };
  }, [loadWorkspaceAndReport]);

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
    conflicts: liveConflicts ?? workspace?.conflicts ?? [],
    restrictionRequests: liveRestrictions ?? workspace?.restrictionRequests ?? [],
    auditLogs: liveAudits ?? workspace?.auditLogs ?? [],
    loadingWorkspace,
    loadWorkspaceAndReport,
    persistUserPrefs,
  };
}
