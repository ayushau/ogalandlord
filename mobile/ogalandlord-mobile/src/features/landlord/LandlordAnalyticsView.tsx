import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  COLORS,
  FLAT_GLOSS,
  formatCompactNaira,
  formatNaira,
  useResponsiveLayout,
} from '../../theme/colors';
import { mobileApiFetch } from '../../lib/api';
import { usePreferences } from '../../i18n/translations';
import {
  AppIcon,
  FormField,
  OfflineOrErrorBanner,
  PickerModalField,
  PrimaryButton,
  SecondaryButton,
  SegmentedTabBar,
  StatusBadge,
} from '../../design-system/DesignSystem';

type AnalyticsPeriodKey = '30d' | '90d' | '6m' | '12m' | 'ytd' | 'all' | 'custom';
type AnalyticsLensKey = 'all' | 'bills' | 'repairs' | 'portfolio';

function humanizeLabel(raw: string): string {
  if (!raw) return 'General';
  return raw
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/_/g, ' ')
    .trim();
}

export const LandlordAnalyticsView: React.FC<{
  organisationId: string | null;
  initialLens?: AnalyticsLensKey;
  onOpenReceivables?: () => void;
  onOpenMaintenance?: () => void;
  onAskAi?: (prompt: string) => void;
}> = ({
  organisationId,
  initialLens = 'all',
  onOpenReceivables,
  onOpenMaintenance,
  onAskAi,
}) => {
  const { fs } = usePreferences();
  const { isUltraNarrow } = useResponsiveLayout();
  const [period, setPeriod] = useState<AnalyticsPeriodKey>('6m');
  const [lens, setLens] = useState<AnalyticsLensKey>(initialLens);
  const [propertyId, setPropertyId] = useState<string>('');
  const [customFrom, setCustomFrom] = useState<string>(() => {
    const d = new Date();
    d.setMonth(d.getMonth() - 3);
    return d.toISOString().slice(0, 10);
  });
  const [customTo, setCustomTo] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [data, setData] = useState<any | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLens(initialLens);
  }, [initialLens]);

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      qs.set('period', period);
      if (period === 'custom') {
        if (customFrom.trim()) qs.set('fromUtc', `${customFrom.trim()}T00:00:00Z`);
        if (customTo.trim()) qs.set('toUtc', `${customTo.trim()}T23:59:59Z`);
      }
      if (propertyId) {
        qs.set('propertyId', propertyId);
      }
      const res = await mobileApiFetch<any>(`/landlord/analytics?${qs.toString()}`, {
        organisationId,
      });
      setData(res);
    } catch (err: any) {
      setError(err.message || 'Unable to load portfolio analytics.');
    } finally {
      setLoading(false);
    }
  }, [period, customFrom, customTo, propertyId, organisationId]);

  useEffect(() => {
    void loadAnalytics();
  }, [loadAnalytics]);

  const portfolio = data?.portfolio || {};
  const rentAndOneOff = data?.rentAndOneOff || {};
  const tenantBills = data?.tenantBills || {};
  const repairs = data?.repairsAndCosts || {};
  const monthlyTrend: any[] = Array.isArray(data?.monthlyTrend) ? data.monthlyTrend : [];
  const engagement = data?.engagement || {};
  const propertiesList: Array<{ id: string; name: string }> = Array.isArray(data?.period?.properties)
    ? data.period.properties
    : [];

  const maxTrendVal = Math.max(
    1,
    ...monthlyTrend.flatMap((m) => [
      Number(m.billsPaidAmount || 0),
      Number(m.totalMaintenanceSpend || 0),
    ])
  );

  const showBills = lens === 'all' || lens === 'bills';
  const showRepairs = lens === 'all' || lens === 'repairs';
  const showPortfolio = lens === 'all' || lens === 'portfolio';

  const kpiColWidth = isUltraNarrow ? '100%' : '48%';

  return (
    <View style={{ gap: 14 }}>
      {/* Header & Refresh */}
      <View style={styles.headerCard}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <AppIcon name="bar-chart-2" size={18} color={COLORS.forest} />
              <Text style={[styles.heading, { fontSize: fs(17.5) }]}>Portfolio Analytics</Text>
            </View>
            <Text style={{ fontSize: fs(12), color: COLORS.slate, marginTop: 2 }}>
              {data?.period?.periodLabel || 'Executive Summary'} · Occupancy, Rent, Tenant Bills &amp; Repairs
            </Text>
          </View>
          <SecondaryButton
            icon="refresh-cw"
            label={loading ? 'Loading…' : 'Refresh'}
            disabled={loading}
            onPress={() => void loadAnalytics()}
          />
        </View>

        {/* Period Selector */}
        <View style={{ gap: 6 }}>
          <Text style={[styles.microLabel, { fontSize: fs(10.5) }]}>SELECT PERIOD</Text>
          <SegmentedTabBar
            activeKey={period}
            onSelect={(next) => setPeriod(next as AnalyticsPeriodKey)}
            items={[
              { key: '30d', label: '30 Days' },
              { key: '90d', label: '90 Days' },
              { key: '6m', label: '6 Months' },
              { key: '12m', label: '12 Months' },
              { key: 'ytd', label: 'YTD' },
              { key: 'all', label: 'All Time' },
              { key: 'custom', label: 'Custom' },
            ]}
          />
        </View>

        {period === 'custom' ? (
          <View style={{ flexDirection: isUltraNarrow ? 'column' : 'row', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <FormField
                label="From Date (YYYY-MM-DD)"
                value={customFrom}
                onChangeText={setCustomFrom}
                placeholder="2026-01-01"
              />
            </View>
            <View style={{ flex: 1 }}>
              <FormField
                label="To Date (YYYY-MM-DD)"
                value={customTo}
                onChangeText={setCustomTo}
                placeholder="2026-12-31"
              />
            </View>
          </View>
        ) : null}

        {propertiesList.length > 0 ? (
          <PickerModalField
            label="Property Scope"
            value={propertyId}
            onSelect={setPropertyId}
            options={[
              { value: '', label: `All Properties (${propertiesList.length})` },
              ...propertiesList.map((p) => ({ value: p.id, label: p.name })),
            ]}
          />
        ) : null}

        <SegmentedTabBar
          variant="chips"
          activeKey={lens}
          onSelect={(next) => setLens(next as AnalyticsLensKey)}
          items={[
            { key: 'all', label: 'Summary' },
            { key: 'bills', label: 'Tenant Bills' },
            { key: 'repairs', label: 'Repairs & Costs' },
            { key: 'portfolio', label: 'Rent & Occupancy' },
          ]}
        />
      </View>

      {error ? <OfflineOrErrorBanner message={error} onRetry={loadAnalytics} /> : null}

      {loading && !data ? (
        <View style={[styles.panelCard, { alignItems: 'center', paddingVertical: 28 }]}>
          <ActivityIndicator size="small" color={COLORS.emerald} />
          <Text style={{ fontSize: fs(12.5), color: COLORS.slate, marginTop: 8 }}>
            Calculating portfolio analytics…
          </Text>
        </View>
      ) : null}

      {/* 6 Executive Summary KPI Cards */}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        <View style={[styles.kpiCard, { width: kpiColWidth, flexGrow: 1 }]}>
          <Text style={[styles.kpiLabel, { fontSize: fs(10.5) }]}>OCCUPANCY RATE</Text>
          <Text style={[styles.kpiValue, { fontSize: fs(19) }]}>
            {Number(portfolio.occupancyRatePercent ?? 0).toFixed(1)}%
          </Text>
          <Text style={[styles.kpiSub, { fontSize: fs(11) }]}>
            {portfolio.occupiedUnits ?? 0} occupied · {portfolio.vacantEnabledUnits ?? 0} vacant
          </Text>
        </View>

        <View style={[styles.kpiCard, { width: kpiColWidth, flexGrow: 1 }]}>
          <Text style={[styles.kpiLabel, { fontSize: fs(10.5) }]}>RENT &amp; LEASE FEES</Text>
          <Text style={[styles.kpiValue, { fontSize: fs(18) }]}>
            {formatCompactNaira(rentAndOneOff.totalCollectedAmount ?? 0)}
          </Text>
          <Text style={[styles.kpiSub, { fontSize: fs(11) }]}>
            Arrears: {formatCompactNaira(rentAndOneOff.outstandingArrearsAmount ?? 0)}
          </Text>
        </View>

        <View
          style={[
            styles.kpiCard,
            { width: kpiColWidth, flexGrow: 1, borderLeftWidth: 3, borderLeftColor: COLORS.emerald },
          ]}
        >
          <Text style={[styles.kpiLabel, { fontSize: fs(10.5), color: COLORS.deepGreen }]}>
            TENANT BILLS PAID
          </Text>
          <Text style={[styles.kpiValue, { fontSize: fs(18), color: COLORS.deepGreen }]}>
            {formatCompactNaira(tenantBills.paidAmount ?? 0)}
          </Text>
          <Text style={[styles.kpiSub, { fontSize: fs(11) }]}>
            {Number(tenantBills.collectionRatePercent ?? 0).toFixed(0)}% of{' '}
            {formatCompactNaira(tenantBills.totalBilledAmount ?? 0)} (excl. rent)
          </Text>
        </View>

        <View
          style={[
            styles.kpiCard,
            { width: kpiColWidth, flexGrow: 1, borderLeftWidth: 3, borderLeftColor: COLORS.gold },
          ]}
        >
          <Text style={[styles.kpiLabel, { fontSize: fs(10.5) }]}>REPAIRS &amp; EXPENSES</Text>
          <Text style={[styles.kpiValue, { fontSize: fs(18) }]}>
            {formatCompactNaira(repairs.combinedMaintenanceOutflow ?? 0)}
          </Text>
          <Text style={[styles.kpiSub, { fontSize: fs(11) }]}>
            {repairs.completedCount ?? 0}/{repairs.totalTicketsCount ?? 0} done · Avg{' '}
            {Number(repairs.averageResolutionDays ?? 0).toFixed(1)}d
          </Text>
        </View>

        <View style={[styles.kpiCard, { width: kpiColWidth, flexGrow: 1 }]}>
          <Text style={[styles.kpiLabel, { fontSize: fs(10.5) }]}>LEASES &amp; AGREEMENTS</Text>
          <Text style={[styles.kpiValue, { fontSize: fs(18) }]}>
            {portfolio.activeTenanciesCount ?? 0} Active
          </Text>
          <Text style={[styles.kpiSub, { fontSize: fs(11) }]}>
            ≤60d expiry: {portfolio.expiringIn60DaysCount ?? 0} · Confirmed:{' '}
            {portfolio.agreementsConfirmedCount ?? 0}/{portfolio.agreementsUploadedCount ?? 0}
          </Text>
        </View>

        <View style={[styles.kpiCard, { width: kpiColWidth, flexGrow: 1 }]}>
          <Text style={[styles.kpiLabel, { fontSize: fs(10.5) }]}>PORTAL ENGAGEMENT</Text>
          <Text style={[styles.kpiValue, { fontSize: fs(18) }]}>
            {engagement.activityTrailActionsCount ?? 0} Actions
          </Text>
          <Text style={[styles.kpiSub, { fontSize: fs(11) }]}>
            {engagement.activeConversationsCount ?? 0} chats · {engagement.announcementsPublishedCount ?? 0} notices
          </Text>
        </View>
      </View>

      {/* Monthly Cashflow & Spend Trend */}
      {lens === 'all' && monthlyTrend.length > 0 ? (
        <View style={styles.panelCard}>
          <Text style={[styles.sectionTitle, { fontSize: fs(14.5) }]}>
            Monthly Tenant Bills Paid vs Repair Spend
          </Text>
          <Text style={{ fontSize: fs(11.5), color: COLORS.slate }}>
            Green = confirmed tenant service bills · Gold = repairs &amp; maintenance spend
          </Text>

          <View style={{ gap: 8, marginTop: 8 }}>
            {monthlyTrend.map((m) => {
              const bPct = Math.round((Number(m.billsPaidAmount || 0) / maxTrendVal) * 100);
              const rPct = Math.round((Number(m.totalMaintenanceSpend || 0) / maxTrendVal) * 100);
              return (
                <View key={m.monthKey} style={styles.monthRow}>
                  <View style={{ width: 54 }}>
                    <Text style={{ fontSize: fs(11.5), fontWeight: '700', color: COLORS.forest }}>
                      {m.monthLabel}
                    </Text>
                  </View>
                  <View style={{ flex: 1, gap: 4 }}>
                    <View style={styles.barTrack}>
                      <View
                        style={{
                          width: `${m.billsPaidAmount > 0 ? Math.max(6, bPct) : 0}%`,
                          height: '100%',
                          backgroundColor: COLORS.emerald,
                        }}
                      />
                    </View>
                    <View style={styles.barTrack}>
                      <View
                        style={{
                          width: `${m.totalMaintenanceSpend > 0 ? Math.max(6, rPct) : 0}%`,
                          height: '100%',
                          backgroundColor: COLORS.gold,
                        }}
                      />
                    </View>
                  </View>
                  <View style={{ alignItems: 'flex-end', minWidth: 74 }}>
                    <Text style={{ fontSize: fs(11), fontWeight: '700', color: COLORS.deepGreen }}>
                      {formatCompactNaira(m.billsPaidAmount || 0)}
                    </Text>
                    <Text style={{ fontSize: fs(11), fontWeight: '700', color: '#9A6B16' }}>
                      {formatCompactNaira(m.totalMaintenanceSpend || 0)}
                    </Text>
                  </View>
                </View>
              );
            })}
          </View>
        </View>
      ) : null}

      {/* TENANT BILLS PAYMENTS ANALYTICS (SEPARATE FROM RENT!) */}
      {showBills ? (
        <View style={styles.panelCard}>
          <View style={{ gap: 4 }}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
              <AppIcon name="credit-card" size={16} color={COLORS.emerald} />
              <Text style={[styles.sectionTitle, { fontSize: fs(15) }]}>
                Tenant Bills Payment Analytics
              </Text>
              <StatusBadge label="Excludes Rent & Lease Fees" tone="success" />
            </View>
            <Text style={{ fontSize: fs(11.5), color: COLORS.slate, lineHeight: 17 }}>
              Recurring security, diesel/power, water, waste &amp; service bills — tracked strictly separately from contracted rent and caution deposits.
            </Text>
          </View>

          {/* Proportional Segmented Bar */}
          <View style={styles.segmentedBar}>
            <View
              style={{
                flex: Math.max(1, Number(tenantBills.paidAmount || 0)),
                backgroundColor: COLORS.emerald,
              }}
            />
            {Number(tenantBills.pendingConfirmationAmount || 0) > 0 ? (
              <View
                style={{
                  flex: Number(tenantBills.pendingConfirmationAmount),
                  backgroundColor: COLORS.gold,
                }}
              />
            ) : null}
            {Number(tenantBills.unpaidAmount || 0) > 0 ? (
              <View
                style={{
                  flex: Number(tenantBills.unpaidAmount),
                  backgroundColor: COLORS.error,
                }}
              />
            ) : null}
          </View>

          <View style={{ gap: 6 }}>
            <View style={styles.statLine}>
              <Text style={[styles.statLineLabel, { fontSize: fs(12) }]}>Confirmed Paid Bills</Text>
              <Text style={[styles.statLineVal, { fontSize: fs(12.5), color: COLORS.deepGreen }]}>
                {formatNaira(tenantBills.paidAmount ?? 0)} ({tenantBills.paidCount ?? 0})
              </Text>
            </View>
            <View style={styles.statLine}>
              <Text style={[styles.statLineLabel, { fontSize: fs(12) }]}>Pending Receipt Review</Text>
              <Text style={[styles.statLineVal, { fontSize: fs(12.5), color: '#9A6B16' }]}>
                {formatNaira(tenantBills.pendingConfirmationAmount ?? 0)} (
                {tenantBills.pendingConfirmationCount ?? 0})
              </Text>
            </View>
            <View style={styles.statLine}>
              <Text style={[styles.statLineLabel, { fontSize: fs(12) }]}>Overdue Service Bills</Text>
              <Text style={[styles.statLineVal, { fontSize: fs(12.5), color: COLORS.error }]}>
                {formatNaira(tenantBills.overdueAmount ?? 0)} ({tenantBills.overdueCount ?? 0})
              </Text>
            </View>
            <View style={styles.statLine}>
              <Text style={[styles.statLineLabel, { fontSize: fs(12) }]}>On-Time Settlement Rate</Text>
              <Text style={[styles.statLineVal, { fontSize: fs(12.5) }]}>
                {Number(tenantBills.onTimeRatePercent ?? 0).toFixed(1)}%
              </Text>
            </View>
          </View>

          {/* Category Bars */}
          {(tenantBills.byCategory || []).length > 0 ? (
            <View style={{ gap: 8, paddingTop: 8, borderTopWidth: 1, borderTopColor: COLORS.hairline }}>
              <Text style={[styles.microLabel, { fontSize: fs(10.5) }]}>BILLS BY CATEGORY</Text>
              {(tenantBills.byCategory || []).map((cat: any) => {
                const total = Math.max(1, Number(cat.totalAmount || 0));
                const paidW = Math.round((Number(cat.paidAmount || 0) / total) * 100);
                return (
                  <View key={cat.category} style={{ gap: 4 }}>
                    <View style={styles.statLine}>
                      <Text style={{ fontSize: fs(12), fontWeight: '700', color: COLORS.charcoal, flex: 1 }}>
                        {humanizeLabel(cat.category)} ({cat.totalCount})
                      </Text>
                      <Text style={{ fontSize: fs(11.5), fontWeight: '700', color: COLORS.deepGreen }}>
                        {formatNaira(cat.paidAmount)} / {formatNaira(cat.totalAmount)}
                      </Text>
                    </View>
                    <View style={styles.barTrack}>
                      <View
                        style={{
                          width: `${cat.paidAmount > 0 ? Math.max(6, paidW) : 0}%`,
                          height: '100%',
                          backgroundColor: COLORS.emerald,
                        }}
                      />
                    </View>
                  </View>
                );
              })}
            </View>
          ) : null}

          {/* Per-Tenant Scorecard */}
          {(tenantBills.perTenantScorecard || []).length > 0 ? (
            <View style={{ gap: 8, paddingTop: 8, borderTopWidth: 1, borderTopColor: COLORS.hairline }}>
              <Text style={[styles.microLabel, { fontSize: fs(10.5) }]}>PER-TENANT BILLS SCORECARD</Text>
              {(tenantBills.perTenantScorecard || []).map((row: any) => (
                <View key={row.tenancyId} style={styles.subItemCard}>
                  <View style={styles.statLine}>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={{ fontSize: fs(13), fontWeight: '700', color: COLORS.charcoal }}>
                        {row.tenantName}
                      </Text>
                      <Text style={{ fontSize: fs(11.5), color: COLORS.slate }}>
                        {row.propertyName} — {row.unitNumber}
                      </Text>
                    </View>
                    <StatusBadge
                      label={`${Number(row.collectionRatePercent ?? 0).toFixed(0)}% Paid`}
                      tone={Number(row.collectionRatePercent ?? 0) >= 80 ? 'success' : 'warning'}
                    />
                  </View>
                  <Text style={{ fontSize: fs(11.5), color: COLORS.slate }}>
                    Paid: <Text style={{ fontWeight: '700', color: COLORS.deepGreen }}>{formatNaira(row.paidAmount)}</Text>{' '}
                    · Overdue: <Text style={{ fontWeight: '700', color: COLORS.error }}>{formatNaira(row.overdueAmount)}</Text>
                  </Text>
                </View>
              ))}
            </View>
          ) : null}

          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 }}>
            {onOpenReceivables ? (
              <SecondaryButton
                icon="credit-card"
                label="Open Upcoming Receivables"
                onPress={onOpenReceivables}
                style={{ flexGrow: 1 }}
              />
            ) : null}
            {onAskAi ? (
              <PrimaryButton
                icon="cpu"
                label="Ask AI About Bills"
                onPress={() =>
                  onAskAi('How much bills have my tenants paid in the last 6 months?')
                }
                style={{ flexGrow: 1 }}
              />
            ) : null}
          </View>
        </View>
      ) : null}

      {/* REPAIRS, WORK ORDERS & MAINTENANCE COST ANALYTICS */}
      {showRepairs ? (
        <View style={styles.panelCard}>
          <View style={{ gap: 4 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <AppIcon name="tool" size={16} color="#9A6B16" />
              <Text style={[styles.sectionTitle, { fontSize: fs(15) }]}>
                Repairs &amp; Maintenance Cost Analytics
              </Text>
            </View>
            <Text style={{ fontSize: fs(11.5), color: COLORS.slate }}>
              Track completed repair costs, standalone property expenses, turnaround speed &amp; category spend.
            </Text>
          </View>

          <View style={{ gap: 6 }}>
            <View style={styles.statLine}>
              <Text style={[styles.statLineLabel, { fontSize: fs(12) }]}>Recorded Repair Spend</Text>
              <Text style={[styles.statLineVal, { fontSize: fs(12.5) }]}>
                {formatNaira(repairs.totalRepairSpend ?? 0)}
              </Text>
            </View>
            <View style={styles.statLine}>
              <Text style={[styles.statLineLabel, { fontSize: fs(12) }]}>Logged Property Expenses</Text>
              <Text style={[styles.statLineVal, { fontSize: fs(12.5) }]}>
                {formatNaira(repairs.loggedPropertyExpenses ?? 0)}
              </Text>
            </View>
            <View style={styles.statLine}>
              <Text style={[styles.statLineLabel, { fontSize: fs(12), fontWeight: '700' }]}>
                Combined Maintenance Outflow
              </Text>
              <Text style={[styles.statLineVal, { fontSize: fs(13), color: COLORS.forest }]}>
                {formatNaira(repairs.combinedMaintenanceOutflow ?? 0)}
              </Text>
            </View>
            <View style={styles.statLine}>
              <Text style={[styles.statLineLabel, { fontSize: fs(12) }]}>Avg Cost / Completed Repair</Text>
              <Text style={[styles.statLineVal, { fontSize: fs(12.5) }]}>
                {formatNaira(repairs.averageCostPerCompletedRepair ?? 0)}
              </Text>
            </View>
            <View style={styles.statLine}>
              <Text style={[styles.statLineLabel, { fontSize: fs(12) }]}>Initiated (Landlord / Tenant)</Text>
              <Text style={[styles.statLineVal, { fontSize: fs(12.5) }]}>
                {repairs.landlordInitiatedCount ?? 0} Landlord · {repairs.tenantReportedCount ?? 0} Tenant
              </Text>
            </View>
          </View>

          {(repairs.byCategory || []).length > 0 ? (
            <View style={{ gap: 8, paddingTop: 8, borderTopWidth: 1, borderTopColor: COLORS.hairline }}>
              <Text style={[styles.microLabel, { fontSize: fs(10.5) }]}>REPAIR SPEND BY CATEGORY</Text>
              {(() => {
                const maxCat = Math.max(
                  1,
                  ...(repairs.byCategory || []).map((c: any) => Number(c.totalSpend || 0))
                );
                return (repairs.byCategory || []).map((cat: any) => {
                  const pct = Math.round((Number(cat.totalSpend || 0) / maxCat) * 100);
                  return (
                    <View key={cat.category} style={{ gap: 4 }}>
                      <View style={styles.statLine}>
                        <Text style={{ fontSize: fs(12), fontWeight: '700', color: COLORS.charcoal, flex: 1 }}>
                          {humanizeLabel(cat.category)} ({cat.completedCount}/{cat.ticketCount} done)
                        </Text>
                        <Text style={{ fontSize: fs(12), fontWeight: '700', color: COLORS.forest }}>
                          {formatNaira(cat.totalSpend)}
                        </Text>
                      </View>
                      <View style={styles.barTrack}>
                        <View
                          style={{
                            width: `${cat.totalSpend > 0 ? Math.max(6, pct) : 4}%`,
                            height: '100%',
                            backgroundColor: COLORS.gold,
                          }}
                        />
                      </View>
                    </View>
                  );
                });
              })()}
            </View>
          ) : null}

          {(repairs.topRepairs || []).length > 0 ? (
            <View style={{ gap: 8, paddingTop: 8, borderTopWidth: 1, borderTopColor: COLORS.hairline }}>
              <Text style={[styles.microLabel, { fontSize: fs(10.5) }]}>TOP REPAIRS &amp; COSTS</Text>
              {(repairs.topRepairs || []).slice(0, 6).map((r: any) => (
                <View key={r.id} style={styles.subItemCard}>
                  <View style={styles.statLine}>
                    <Text style={{ flex: 1, fontSize: fs(12.5), fontWeight: '700', color: COLORS.charcoal }}>
                      #{r.ticketNumber} · {r.title}
                    </Text>
                    <Text style={{ fontSize: fs(12.5), fontWeight: '800', color: COLORS.forest }}>
                      {formatNaira(r.totalRecordedCost ?? 0)}
                    </Text>
                  </View>
                  <Text style={{ fontSize: fs(11.5), color: COLORS.slate }}>
                    {r.propertyName} ({r.unitNumber}) · {r.status} · By {r.initiatedBy}
                  </Text>
                </View>
              ))}
            </View>
          ) : null}

          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 }}>
            {onOpenMaintenance ? (
              <SecondaryButton
                icon="tool"
                label="Open Maintenance"
                onPress={onOpenMaintenance}
                style={{ flexGrow: 1 }}
              />
            ) : null}
            {onAskAi ? (
              <PrimaryButton
                icon="cpu"
                label="Ask AI About Repairs"
                onPress={() => onAskAi('Analyse my repairs and total repair costs')}
                style={{ flexGrow: 1 }}
              />
            ) : null}
          </View>
        </View>
      ) : null}

      {/* PORTFOLIO & RENT PERFORMANCE BY PROPERTY */}
      {showPortfolio ? (
        <View style={styles.panelCard}>
          <Text style={[styles.sectionTitle, { fontSize: fs(15) }]}>
            Portfolio Yield &amp; Per-Property Breakdown
          </Text>
          <View style={{ gap: 6 }}>
            <View style={styles.statLine}>
              <Text style={[styles.statLineLabel, { fontSize: fs(12) }]}>Contracted Annual Rent Roll</Text>
              <Text style={[styles.statLineVal, { fontSize: fs(12.5), color: COLORS.deepGreen }]}>
                {formatNaira(portfolio.contractedAnnualRentRoll ?? 0)}
              </Text>
            </View>
            <View style={styles.statLine}>
              <Text style={[styles.statLineLabel, { fontSize: fs(12) }]}>Vacant Units Potential</Text>
              <Text style={[styles.statLineVal, { fontSize: fs(12.5) }]}>
                {formatNaira(portfolio.vacantAnnualPotentialRent ?? 0)}
              </Text>
            </View>
            <View style={styles.statLine}>
              <Text style={[styles.statLineLabel, { fontSize: fs(12), fontWeight: '700' }]}>
                100% Occupancy Potential
              </Text>
              <Text style={[styles.statLineVal, { fontSize: fs(13), color: COLORS.forest }]}>
                {formatNaira(portfolio.fullOccupancyPotentialRent ?? 0)}
              </Text>
            </View>
            <View style={styles.statLine}>
              <Text style={[styles.statLineLabel, { fontSize: fs(12) }]}>Security Deposits Held</Text>
              <Text style={[styles.statLineVal, { fontSize: fs(12.5) }]}>
                {formatNaira(rentAndOneOff.securityDepositsHeld ?? 0)}
              </Text>
            </View>
          </View>

          {(portfolio.byProperty || []).map((p: any) => (
            <View key={p.propertyId} style={styles.subItemCard}>
              <View style={styles.statLine}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={{ fontSize: fs(13), fontWeight: '700', color: COLORS.charcoal }}>
                    {p.propertyName}
                  </Text>
                  <Text style={{ fontSize: fs(11), color: COLORS.slate }}>{p.location}</Text>
                </View>
                <StatusBadge
                  label={`${Number(p.occupancyRatePercent ?? 0).toFixed(0)}% (${p.occupiedUnits}/${p.totalUnits})`}
                  tone="neutral"
                />
              </View>
              <Text style={{ fontSize: fs(11.5), color: COLORS.slate }}>
                Rent Roll: <Text style={{ fontWeight: '700', color: COLORS.forest }}>{formatCompactNaira(p.annualRentRoll ?? 0)}</Text>{' '}
                · Bills Paid: <Text style={{ fontWeight: '700', color: COLORS.deepGreen }}>{formatCompactNaira(p.billsPaidInPeriod ?? 0)}</Text>{' '}
                · Repairs: <Text style={{ fontWeight: '700', color: '#9A6B16' }}>{formatCompactNaira(p.repairAndExpenseSpendInPeriod ?? 0)}</Text>
              </Text>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  headerCard: {
    padding: 14,
    gap: 12,
    ...FLAT_GLOSS.card,
  },
  panelCard: {
    padding: 14,
    gap: 12,
    ...FLAT_GLOSS.card,
  },
  kpiCard: {
    padding: 12,
    gap: 4,
    ...FLAT_GLOSS.card,
  },
  subItemCard: {
    padding: 10,
    gap: 4,
    ...FLAT_GLOSS.subCard,
  },
  heading: {
    fontWeight: '800',
    color: COLORS.forest,
  },
  sectionTitle: {
    fontWeight: '800',
    color: COLORS.charcoal,
    flexShrink: 1,
  },
  microLabel: {
    fontWeight: '800',
    letterSpacing: 0.5,
    color: COLORS.slate,
  },
  kpiLabel: {
    fontWeight: '800',
    letterSpacing: 0.4,
    color: COLORS.slate,
  },
  kpiValue: {
    fontWeight: '800',
    color: COLORS.forest,
  },
  kpiSub: {
    color: COLORS.slate,
  },
  monthRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  barTrack: {
    height: 7,
    borderRadius: 3,
    backgroundColor: '#EAF0EC',
    overflow: 'hidden',
  },
  segmentedBar: {
    height: 10,
    borderRadius: 4,
    flexDirection: 'row',
    overflow: 'hidden',
    backgroundColor: '#EAF0EC',
  },
  statLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  statLineLabel: {
    color: COLORS.slate,
    flex: 1,
  },
  statLineVal: {
    fontWeight: '800',
    color: COLORS.charcoal,
  },
});
