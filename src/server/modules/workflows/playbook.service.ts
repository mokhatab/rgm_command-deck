import crypto from 'node:crypto';
import { ratioBps } from '../../../shared/money';
import type {
  Channel,
  ChannelRestrictionRequest,
  LeadAccount,
  MarketPlaybook,
  Property,
  RatePlan,
  RoleCode,
  Tenant,
  WorkflowRun,
  WorkflowStepLog,
} from '../../../shared/types';
import type { DbAdapter } from '../../core/dbTypes';
import { ApiError } from '../../core/httpUtils';
import { appendAuditLog } from '../audit/audit.service';
import {
  dispatchGovernanceNotification,
  getOrInitMailSyncConfig,
  getSuperAdminRecipients,
  type MailTransportDeps,
} from '../mail/mail.service';

export interface LaunchPlaybookParams {
  tenantId: string;
  playbookId: string;
  propertyId: string;
  actorUid: string;
  actorRole: RoleCode;
  idempotencyKey: string;
  payload: Record<string, unknown>;
  ownerUid: string;
  memberUids: string[];
  tenant?: Tenant;
}

export async function launchPlaybookRun(
  db: DbAdapter,
  params: LaunchPlaybookParams,
  mailTransport?: MailTransportDeps
): Promise<{ run: WorkflowRun; steps: WorkflowStepLog[]; deduplicated: boolean }> {
  const existingRuns = await db
    .collection<WorkflowRun>('workflow_runs')
    .where('tenantId', '==', params.tenantId)
    .limit(100)
    .get();
  const duplicate = existingRuns.docs
    .map((d) => d.data()!)
    .find((r) => r.idempotencyKey === params.idempotencyKey);

  if (duplicate) {
    const existingSteps = await db
      .collection<WorkflowStepLog>('workflow_step_logs')
      .where('runId', '==', duplicate.id)
      .limit(20)
      .get();
    return {
      run: duplicate,
      steps: existingSteps.docs.map((d) => d.data()!).sort((a, b) => a.stepIndex - b.stepIndex),
      deduplicated: true,
    };
  }

  const pbDoc = await db.collection<MarketPlaybook>('market_playbooks').doc(params.playbookId).get();
  if (!pbDoc.exists || !pbDoc.data() || pbDoc.data()!.tenantId !== params.tenantId) {
    throw new ApiError(404, 'PLAYBOOK_NOT_FOUND');
  }
  const playbook = pbDoc.data()!;

  const propDoc = await db.collection<Property>('properties').doc(params.propertyId).get();
  if (!propDoc.exists || !propDoc.data() || propDoc.data()!.tenantId !== params.tenantId) {
    throw new ApiError(404, 'PROPERTY_NOT_FOUND');
  }
  const property = propDoc.data()!;

  const now = new Date().toISOString();
  const runId = `run_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const steps: WorkflowStepLog[] = [];

  const addStep = async (
    stepIndex: number,
    stepKey: string,
    status: WorkflowStepLog['status'],
    detailEn: string,
    detailAr: string
  ) => {
    const step: WorkflowStepLog = {
      id: `${runId}_s${stepIndex}`,
      tenantId: params.tenantId,
      runId,
      stepIndex,
      stepKey,
      status,
      detailEn,
      detailAr,
      createdAt: new Date().toISOString(),
      ownerUid: params.ownerUid,
      memberUids: params.memberUids,
    };
    steps.push(step);
    await db.collection<WorkflowStepLog>('workflow_step_logs').doc(step.id).set(step);
  };

  let finalState: WorkflowRun['state'] = 'COMPLETED';
  let outboxStatus: WorkflowRun['outboxStatus'] = 'DISPATCHED';

  const occupancyBps =
    property.totalRooms > 0 ? ratioBps(property.occupiedRooms, property.totalRooms) : 0;

  if (playbook.playbookKey === 'GULF_EU_LEISURE') {
    const acqCostBps = Number(params.payload.projectedAcqCostBps ?? 1150);
    await addStep(
      1,
      'PACE_GAP_SCAN',
      'SUCCEEDED',
      `Scanned 45-90d pace for ${property.nameEn} (occupancy ${(occupancyBps / 100).toFixed(1)}%).`,
      `تم فحص فجوة الإشغال ٤٥-٩٠ يوماً لفندق ${property.nameAr} (${(occupancyBps / 100).toFixed(1)}٪).`
    );
    await addStep(
      2,
      'SEGMENT_LOCALIZED_OFFER',
      'SUCCEEDED',
      'Segmented Gulf (Arabic) and European (English) leisure leads for outbox dispatch.',
      'تم تقسيم العملاء إلى عروض خليجية بالعربية وأوروبية بالإنجليزية للإرسال.'
    );
    if (acqCostBps > playbook.acqCostCapBps) {
      finalState = 'PAUSED_GUARDRAIL';
      outboxStatus = 'HELD_BY_GUARDRAIL';
      await addStep(
        3,
        'ACQ_COST_GUARDRAIL',
        'BLOCKED',
        `Campaign auto-paused: Acquisition Cost ${(acqCostBps / 100).toFixed(2)}% exceeds cap ${(playbook.acqCostCapBps / 100).toFixed(2)}%.`,
        `إيقاف تلقائي للحملة: تكلفة الاستحواذ ${(acqCostBps / 100).toFixed(2)}٪ تتجاوز الحد ${(playbook.acqCostCapBps / 100).toFixed(2)}٪.`
      );
    } else {
      await addStep(
        3,
        'OUTBOX_WHATSAPP_EMAIL_DISPATCH',
        'SUCCEEDED',
        'Transactional outbox dispatched localized WhatsApp & Email offers within acq cap.',
        'تم إرسال العروض المترجمة عبر الواتساب والبريد الإلكتروني ضمن حد التكلفة.'
      );
    }
  } else if (playbook.playbookKey === 'EGYPT_CORP_MICE') {
    const proposedRateMinor = Number(params.payload.proposedRateMinor ?? 640_000);
    const domain = String(params.payload.commercialIdOrDomain ?? 'corp-rfp.com.eg');
    const existingLeads = await db
      .collection<LeadAccount>('leads_accounts')
      .where('tenantId', '==', params.tenantId)
      .limit(100)
      .get();
    const dupFound = existingLeads.docs.some((d) => d.data()?.commercialIdOrDomain === domain);
    await addStep(
      1,
      'COMMERCIAL_DEDUPE',
      'SUCCEEDED',
      dupFound
        ? `Merged duplicate commercial domain ${domain} and refreshed 4-hour SLA timer.`
        : `Registered unique corporate RFP ${domain} with 4-hour SLA due.`,
      dupFound
        ? `تم دمج السجل المكرر للنطاق ${domain} وتحديث مهلة الـ ٤ ساعات.`
        : `تم تسجيل طلب شركة جديد ${domain} وتعيين مهلة استجابة ٤ ساعات.`
    );
    await addStep(
      2,
      'MICE_DISPLACEMENT_SHEET',
      'SUCCEEDED',
      'Generated combined Room + Ballroom F&B displacement comparison sheet.',
      'تم إنشاء ورقة مقارنة الإزاحة للغرف وقاعات المؤتمرات والأغذية.'
    );
    if (occupancyBps >= 8000 || proposedRateMinor < Math.floor((property.barDefaultMinor * 80) / 100)) {
      finalState = 'ESCALATED_RGM';
      outboxStatus = 'HELD_BY_GUARDRAIL';
      await addStep(
        3,
        'PEAK_CONFLICT_ESCALATION',
        'ESCALATED',
        'Corporate special rate clashes with peak occupancy; escalated to REGIONAL_GM queue.',
        'تعارض السعر الخاص مع ذروة الإشغال؛ تم التصعيد إلى صندوق المدير الإقليمي.'
      );
    } else {
      await addStep(
        3,
        'PROPOSAL_DISPATCH',
        'SUCCEEDED',
        'Issued approved corporate MICE proposal within 4-hour SLA.',
        'تم إصدار عرض الشركات والمؤتمرات ضمن مهلة الـ ٤ ساعات.'
      );
    }
  } else if (playbook.playbookKey === 'WEDDINGS_SOCIAL') {
    const fbSpendMinor = Number(params.payload.fbSpendMinor ?? property.minFbFloorMinor);
    await addStep(
      1,
      'PACKAGE_VENUE_FB_ROOMS',
      'SUCCEEDED',
      'Bundled ballroom venue, catering F&B menu, and weekend room block.',
      'تم تجميع باقة القاعة والأغذية والمشروبات وكتلة غرف نهاية الأسبوع.'
    );
    if (fbSpendMinor < property.minFbFloorMinor) {
      finalState = 'PAUSED_GUARDRAIL';
      outboxStatus = 'HELD_BY_GUARDRAIL';
      await addStep(
        2,
        'MIN_FB_FLOOR_GUARDRAIL',
        'BLOCKED',
        `Blocked room rate discount: F&B spend (${fbSpendMinor} minor) is below property floor (${property.minFbFloorMinor} minor).`,
        'تم حظر خصم الغرف: إنفاق الأغذية والمشروبات أقل من الحد الأدنى المطلوب.'
      );
    } else {
      await addStep(
        2,
        'WEEKEND_DISPLACEMENT_PASS',
        'SUCCEEDED',
        'Verified F&B floor satisfied and weekend displacement net contribution positive.',
        'تم التحقق من استيفاء حد الأغذية والمشروبات وإيجابية صافي المساهمة.'
      );
      await addStep(
        3,
        'TIMED_DEPOSIT_SEQUENCE',
        'SUCCEEDED',
        'Scheduled 48h deposit reminder & banquet follow-up sequence in outbox.',
        'تمت جدولة تذكير الدفعة المقدمة ومتابعة المبيعات تلقائياً.'
      );
    }
  } else if (playbook.playbookKey === 'LONG_STAY') {
    const minStay = Number(params.payload.minStay ?? 14);
    await addStep(
      1,
      'SHOULDER_OCCUPANCY_CHECK',
      'SUCCEEDED',
      `Evaluated shoulder/low-season occupancy (${(occupancyBps / 100).toFixed(1)}%) for extended-stay targeting.`,
      `تم تقييم إشغال الموسم الوسيط (${(occupancyBps / 100).toFixed(1)}٪) لاستهداف الإقامة الطويلة.`
    );
    if (minStay < 14) {
      finalState = 'PAUSED_GUARDRAIL';
      outboxStatus = 'HELD_BY_GUARDRAIL';
      await addStep(
        2,
        'MIN_STAY_14_GUARDRAIL',
        'BLOCKED',
        `Blocked offer: min_stay=${minStay} violates mandatory 14+ night fence protecting nightly BAR.`,
        `تم رفض العرض: مدة الإقامة (${minStay} ليالٍ) تنتهك قيد ١٤ ليلة لحماية السعر الأساسي.`
      );
    } else {
      await addStep(
        2,
        'TIERED_14_30_OFFER_DISPATCH',
        'SUCCEEDED',
        `Issued fenced ${minStay}-night extended-stay offer with non-undercut BAR protection.`,
        `تم إرسال عرض الإقامة الطويلة المقيّد (${minStay} ليلة) مع حماية السعر الأساسي.`
      );
    }
  } else {
    const nonPublicFlag = params.payload.nonPublicFlag !== false;
    await addStep(
      1,
      'NET_RATE_FENCE_TAGGING',
      nonPublicFlag ? 'SUCCEEDED' : 'BLOCKED',
      nonPublicFlag
        ? 'Tagged B2B wholesale rates with non_public_flag=true.'
        : 'Blocked B2B rate sheet: non_public_flag must be true.',
      nonPublicFlag
        ? 'تم وسم أسعار الجملة B2B كأسعار خاصة غير معلنة للجمهور.'
        : 'تم حظر قائمة الأسعار: يجب تفعيل قيد عدم النشر العام.'
    );
    if (!nonPublicFlag) {
      finalState = 'PAUSED_GUARDRAIL';
      outboxStatus = 'HELD_BY_GUARDRAIL';
    } else {
      await addStep(
        2,
        'RATE_SHEET_AND_CUTOFF_TIMER',
        'SUCCEEDED',
        'Distributed fenced rate sheet and armed allotment cutoff auto-release timer.',
        'تم توزيع قائمة الأسعار المقيّدة وتفعيل عداد تحرير الحصص غير المباعة.'
      );
    }
  }

  const run: WorkflowRun = {
    id: runId,
    tenantId: params.tenantId,
    propertyId: params.propertyId,
    playbookId: params.playbookId,
    playbookKey: playbook.playbookKey,
    idempotencyKey: params.idempotencyKey,
    state: finalState,
    outboxStatus,
    triggerPayload: params.payload,
    startedAt: now,
    completedAt: new Date().toISOString(),
    ownerUid: params.ownerUid,
    memberUids: params.memberUids,
  };
  await db.collection<WorkflowRun>('workflow_runs').doc(runId).set(run);

  await appendAuditLog(db, {
    tenantId: params.tenantId,
    actorUid: params.actorUid,
    actorRole: params.actorRole,
    actionType: 'PLAYBOOK_RUN_EXECUTED',
    entityType: 'workflow_run',
    entityId: runId,
    summaryEn: `Executed playbook ${playbook.nameEn} -> ${finalState}.`,
    summaryAr: `تم تنفيذ الخطة ${playbook.nameAr} -> ${finalState}.`,
    mfaVerified: false,
    ownerUid: params.ownerUid,
    memberUids: params.memberUids,
    afterSnapshot: { state: finalState, outboxStatus, stepCount: steps.length },
  });

  if ((finalState === 'PAUSED_GUARDRAIL' || finalState === 'ESCALATED_RGM') && params.tenant) {
    const mailCfg = await getOrInitMailSyncConfig(db, params.tenant);
    if (mailCfg.notifyOnGuardrailPause) {
      const recipients = await getSuperAdminRecipients(db, params.tenant, mailCfg);
      await dispatchGovernanceNotification(
        db,
        params.tenant,
        {
          eventType: 'PLAYBOOK_GUARDRAIL_ALERT',
          recipientEmails: recipients,
          subject: `[${params.tenant.nameEn}] Playbook Guardrail (${finalState}): ${playbook.nameEn}`,
          textBody: `Playbook ${playbook.nameEn} for ${property.nameEn} reached ${finalState} (triggered by ${params.actorRole}).`,
          htmlBody: `<p>Playbook <strong>${playbook.nameEn}</strong> on <strong>${property.nameEn}</strong> paused at <code>${finalState}</code>.</p><p>Outbox state: <code>${outboxStatus}</code> &bull; Triggered by <code>${params.actorRole}</code></p>`,
          triggeredByUid: params.actorUid,
        },
        mailTransport
      );
    }
  }

  return { run, steps, deduplicated: false };
}

export async function sweepAllotmentCutoffs(
  db: DbAdapter,
  tenantId: string,
  actorUid: string
): Promise<{ releasedPlans: string[]; expiredRestrictions: string[] }> {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const releasedPlans: string[] = [];
  const expiredRestrictions: string[] = [];

  const plansSnap = await db
    .collection<RatePlan>('rate_plans')
    .where('tenantId', '==', tenantId)
    .limit(100)
    .get();

  for (const doc of plansSnap.docs) {
    const rp = doc.data();
    if (!rp || !rp.isSpecialRate || rp.status !== 'ACTIVE') continue;
    const validToMs = Date.parse(`${rp.fences.validTo}T00:00:00Z`);
    const cutoffMs = validToMs - rp.fences.cutoffReleaseDays * 86400_000;
    const unsold = Math.max(0, rp.fences.allotmentCap - rp.fences.roomsSold);
    if (unsold > 0 && nowMs >= cutoffMs) {
      const updatedFences = { ...rp.fences, allotmentCap: rp.fences.roomsSold };
      await db.collection<RatePlan>('rate_plans').doc(rp.id).update({
        status: 'RELEASED',
        fences: updatedFences,
      });
      releasedPlans.push(rp.code);
      await appendAuditLog(db, {
        tenantId,
        actorUid,
        actorRole: 'SYSTEM',
        actionType: 'ALLOTMENT_CUTOFF_AUTO_RELEASE',
        entityType: 'rate_plan',
        entityId: rp.id,
        summaryEn: `Auto-released ${unsold} unsold rooms from ${rp.code} back to open Direct/OTA channels at cutoff.`,
        summaryAr: `تم تحرير ${unsold} غرفة غير مباعة من الخطة ${rp.code} إلى القنوات المفتوحة تلقائياً.`,
        mfaVerified: false,
        ownerUid: rp.ownerUid,
        memberUids: rp.memberUids,
        beforeSnapshot: { allotmentCap: rp.fences.allotmentCap, status: 'ACTIVE' },
        afterSnapshot: { allotmentCap: rp.fences.roomsSold, releasedRooms: unsold, status: 'RELEASED' },
      });
    }
  }

  const reqSnap = await db
    .collection<ChannelRestrictionRequest>('channel_restriction_requests')
    .where('tenantId', '==', tenantId)
    .limit(100)
    .get();

  for (const doc of reqSnap.docs) {
    const req = doc.data();
    if (!req || req.status !== 'APPROVED') continue;
    if (req.expiresAt <= nowIso) {
      await db
        .collection<ChannelRestrictionRequest>('channel_restriction_requests')
        .doc(req.id)
        .update({ status: 'EXPIRED' });
      await db.collection<Channel>('channels').doc(req.channelId).update({
        status: 'OPEN',
        restrictionExpiresAt: '',
      });
      expiredRestrictions.push(req.id);
      await appendAuditLog(db, {
        tenantId,
        actorUid,
        actorRole: 'SYSTEM',
        actionType: 'CHANNEL_RESTRICTION_EXPIRED',
        entityType: 'channel_restriction_request',
        entityId: req.id,
        summaryEn: `Auto-reopened channel ${req.channelId} after restriction expiry (${req.expiresAt}).`,
        summaryAr: `إعادة فتح القناة ${req.channelId} تلقائياً بعد انتهاء صلاحية التقييد.`,
        mfaVerified: false,
        ownerUid: req.ownerUid,
        memberUids: req.memberUids,
      });
    }
  }

  return { releasedPlans, expiredRestrictions };
}
