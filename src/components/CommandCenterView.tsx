'use client';

import { useEffect, useMemo, useState } from 'react';
import { evaluateSpecialRate } from '@/shared/engine';
import { getMessages } from '@/shared/i18n';
import { parseMajorStringToMinor } from '@/shared/money';
import {
  PREVIEW_CHANNELS,
  PREVIEW_PIPELINES,
  PREVIEW_PROPERTY,
} from '@/shared/previewFixtures';
import type {
  Channel,
  CurrencyCode,
  FxRate,
  LocaleCode,
  Pipeline,
  PropertyCommandSummary,
} from '@/shared/types';
import { PortfolioSelectorGrid } from './command-center/PortfolioSelectorGrid';
import { PropertyLedgerKpiPanel } from './command-center/PropertyLedgerKpiPanel';
import { RateDisplacementSimulator } from './command-center/RateDisplacementSimulator';

interface CommandCenterViewProps {
  locale: LocaleCode;
  reportingCurrency: CurrencyCode;
  isAuthenticated: boolean;
  summaries: PropertyCommandSummary[];
  selectedPropertyId: string;
  onSelectProperty: (id: string) => void;
  channels: Channel[];
  pipelines: Pipeline[];
  fxRates: FxRate[];
  onEvaluateAndPersist: (payload: Record<string, unknown>) => Promise<void>;
  onRequireSignIn: () => Promise<void>;
}

export function CommandCenterView({
  locale,
  reportingCurrency,
  isAuthenticated,
  summaries,
  selectedPropertyId,
  onSelectProperty,
  channels,
  pipelines,
  fxRates,
  onEvaluateAndPersist,
  onRequireSignIn,
}: CommandCenterViewProps) {
  const t = getMessages(locale);

  const activeSummary =
    summaries.find((s) => s.property.id === selectedPropertyId) || summaries[0] || null;
  const activeProp = activeSummary?.property || PREVIEW_PROPERTY;

  const propPipelines: [Pipeline, Pipeline, ...Pipeline[]] = useMemo(() => {
    const list = pipelines.filter((p) => p.propertyId === activeProp.id);
    const first = list[0];
    const second = list[1];
    if (!first) return PREVIEW_PIPELINES;
    if (!second) return [first, first];
    return [first, second, ...list.slice(2)];
  }, [pipelines, activeProp.id]);

  const propChannels: [Channel, ...Channel[]] = useMemo(() => {
    const list = channels.filter((c) => c.propertyId === activeProp.id);
    const first = list[0];
    if (!first) return PREVIEW_CHANNELS;
    return [first, ...list.slice(1)];
  }, [channels, activeProp.id]);

  const today = new Date().toISOString().slice(0, 10);
  const in30Days = new Date(Date.now() + 30 * 86400_000).toISOString().slice(0, 10);
  const in3Days = new Date(Date.now() + 3 * 86400_000).toISOString().slice(0, 10);

  const [proposedPipelineId, setProposedPipelineId] = useState(
    propPipelines[1].id || propPipelines[0].id
  );
  const [competingPipelineId, setCompetingPipelineId] = useState(propPipelines[0].id);
  const [barMajor, setBarMajor] = useState('9500.00');
  const [proposedRateMajor, setProposedRateMajor] = useState('6400.00');
  const [rooms, setRooms] = useState(10);
  const [nights, setNights] = useState(3);
  const [fbRevMajor, setFbRevMajor] = useState('9000.00');
  const [campaignCostMajor, setCampaignCostMajor] = useState('450.00');
  const [minStayFence, setMinStayFence] = useState(2);
  const [allotmentCap, setAllotmentCap] = useState(15);
  const [nonPublicFlag, setNonPublicFlag] = useState(true);
  const [cutoffReleaseDays, setCutoffReleaseDays] = useState(5);
  const [busy, setBusy] = useState(false);
  const [submitNotice, setSubmitNotice] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    const pList = pipelines.filter((p) => p.propertyId === activeProp.id);
    const first = pList[0] ?? PREVIEW_PIPELINES[0];
    const second = pList[1] ?? first;
    setProposedPipelineId(second.id);
    setCompetingPipelineId(first.id);

    const barStr = (activeProp.barDefaultMinor / 100).toFixed(2);
    const specialStr = ((activeProp.barDefaultMinor * 68) / 10000).toFixed(2);
    setBarMajor(barStr);
    setProposedRateMajor(specialStr);
    setFbRevMajor(activeProp.baseCurrency === 'USD' ? '1200.00' : '9000.00');
    setCampaignCostMajor(activeProp.baseCurrency === 'USD' ? '120.00' : '450.00');
  }, [activeProp.id, activeProp.barDefaultMinor, activeProp.baseCurrency, pipelines]);

  const liveEval = useMemo(() => {
    const pPip = propPipelines.find((p) => p.id === proposedPipelineId) ?? propPipelines[1];
    const cPip = propPipelines.find((p) => p.id === competingPipelineId) ?? propPipelines[0];
    const pCh = propChannels.find((c) => c.id === pPip.channelId) ?? propChannels[0];
    const cCh = propChannels.find((c) => c.id === cPip.channelId) ?? propChannels[0];

    try {
      const barMinor = parseMajorStringToMinor(barMajor || '0');
      const propRateMinor = parseMajorStringToMinor(proposedRateMajor || '0');
      const fbMinor = parseMajorStringToMinor(fbRevMajor || '0');
      const campMinor = parseMajorStringToMinor(campaignCostMajor || '0');

      return evaluateSpecialRate({
        property: activeProp,
        proposedPipeline: pPip,
        proposedChannel: pCh,
        competingPipeline: cPip,
        competingChannel: cCh,
        currency: activeProp.baseCurrency,
        barReferenceMinor: barMinor,
        proposedRateMinor: propRateMinor,
        allowedVarianceBps: 2000,
        isSpecialRate: true,
        fences: {
          pipelineId: pPip.id,
          marketSegment: pPip.marketSegment,
          validFrom: today,
          validTo: in30Days,
          allotmentCap,
          roomsSold: 0,
          minStay: minStayFence,
          nonPublicFlag,
          cutoffReleaseDays,
        },
        checkInDate: today,
        checkOutDate: in3Days,
        rooms: Math.max(1, rooms),
        nights: Math.max(1, nights),
        fbRevMinor: fbMinor,
        campaignCostMinor: campMinor,
        fxSnapshotDate: today,
        fxRatesUsed: { EGP: 1_000_000, USD: 49_500_000, EUR: 53_800_000 },
      });
    } catch {
      return null;
    }
  }, [
    propPipelines,
    propChannels,
    proposedPipelineId,
    competingPipelineId,
    barMajor,
    proposedRateMajor,
    fbRevMajor,
    campaignCostMajor,
    activeProp,
    today,
    in30Days,
    in3Days,
    allotmentCap,
    minStayFence,
    nonPublicFlag,
    cutoffReleaseDays,
    rooms,
    nights,
  ]);

  const handlePersistEvaluation = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    setSubmitNotice(null);
    if (!isAuthenticated) {
      await onRequireSignIn();
      return;
    }
    const pPip = propPipelines.find((p) => p.id === proposedPipelineId) ?? propPipelines[0];
    const cPip = propPipelines.find((p) => p.id === competingPipelineId) ?? propPipelines[0];
    setBusy(true);
    try {
      await onEvaluateAndPersist({
        propertyId: activeProp.id,
        proposedPipelineId: pPip.id,
        competingPipelineId: cPip.id,
        currency: activeProp.baseCurrency,
        barReferenceMajor: barMajor,
        proposedRateMajor,
        allowedVarianceBps: 2000,
        isSpecialRate: true,
        checkInDate: today,
        checkOutDate: in3Days,
        rooms,
        nights,
        fbRevMajor,
        campaignCostMajor,
        fences: {
          pipelineId: pPip.id,
          marketSegment: pPip.marketSegment,
          validFrom: today,
          validTo: in30Days,
          allotmentCap,
          roomsSold: 0,
          minStay: minStayFence,
          nonPublicFlag,
          cutoffReleaseDays,
        },
        persist: true,
      });
      setSubmitNotice(t.evaluationPersisted);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <PortfolioSelectorGrid
        locale={locale}
        reportingCurrency={reportingCurrency}
        summaries={summaries}
        activePropertyId={activeSummary?.property.id}
        onSelectProperty={onSelectProperty}
      />

      <PropertyLedgerKpiPanel
        locale={locale}
        reportingCurrency={reportingCurrency}
        activeProperty={activeProp}
        activeSummary={activeSummary}
        fxRates={fxRates}
      />

      <RateDisplacementSimulator
        locale={locale}
        activeProperty={activeProp}
        pipelines={propPipelines}
        isAuthenticated={isAuthenticated}
        proposedPipelineId={proposedPipelineId}
        competingPipelineId={competingPipelineId}
        barMajor={barMajor}
        proposedRateMajor={proposedRateMajor}
        rooms={rooms}
        nights={nights}
        fbRevMajor={fbRevMajor}
        campaignCostMajor={campaignCostMajor}
        minStayFence={minStayFence}
        allotmentCap={allotmentCap}
        cutoffReleaseDays={cutoffReleaseDays}
        nonPublicFlag={nonPublicFlag}
        busy={busy}
        submitError={submitError}
        submitNotice={submitNotice}
        liveEval={liveEval}
        onChangeProposedPipelineId={setProposedPipelineId}
        onChangeCompetingPipelineId={setCompetingPipelineId}
        onChangeBarMajor={setBarMajor}
        onChangeProposedRateMajor={setProposedRateMajor}
        onChangeRooms={setRooms}
        onChangeNights={setNights}
        onChangeFbRevMajor={setFbRevMajor}
        onChangeCampaignCostMajor={setCampaignCostMajor}
        onChangeMinStayFence={setMinStayFence}
        onChangeAllotmentCap={setAllotmentCap}
        onChangeCutoffReleaseDays={setCutoffReleaseDays}
        onChangeNonPublicFlag={setNonPublicFlag}
        onSubmit={handlePersistEvaluation}
      />
    </div>
  );
}
