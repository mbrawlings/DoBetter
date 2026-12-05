import * as React from 'react';
import { Pressable, ScrollView, StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import { ActivityIndicator, Icon, Text } from 'react-native-paper';
import { useFocusEffect, useRoute } from '@react-navigation/native';
import { useQuery } from '@apollo/client';
import { formatHumanDate } from '../components/inputs/DateInput';
import LogModal from '../components/modals/LogModal';
import { BackButton, KeyFactChip, NavBar, NavLink, SectionHeading } from '../components/ui';
import { ASSET_LOGS_QUERY, ASSET_QUERY, ASSETS_QUERY, PROCEDURES_QUERY } from '../graphql/operations';
import { colorsLight, fontFamily, radius, shadows } from '../theme/theme';
import { Asset, descendantIds, isRealm, realmIcon, realmLabel } from '../utils/asset';
import { formatCost, formatMeter, groupLogsByMonth, monthDay } from '../utils/log';

const NOTE_PREVIEW_LINES = 4;
const HISTORY_PREVIEW_COUNT = 5;

type AssetFields = {
  id: string;
  name: string;
  realm: string;
  parentId?: string | null;
  note?: string | null;
  favorite?: boolean | null;
};

type ProcedureRow = {
  id: string;
  assetId: string;
  title: string;
};

type LogRow = {
  id: string;
  assetId: string;
  procedureId: string;
  date?: string | null;
  cost?: number | null;
  note?: string | null;
  title: string;
  meter?: { unit: string; value: number } | null;
};

function toAsset(raw: AssetFields): Asset | null {
  if (!isRealm(raw.realm)) return null;
  return {
    id: raw.id,
    name: raw.name,
    realm: raw.realm,
    parentId: raw.parentId,
    note: raw.note,
    favorite: Boolean(raw.favorite),
  };
}

function countLabel(count: number, singular: string, plural: string): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

function lastDoneText(log: LogRow | undefined): string {
  if (!log) return 'Not logged yet';
  const parts = [formatHumanDate(log.date ?? ''), formatCost(log.cost), formatMeter(log.meter)].filter(Boolean);
  return parts.length > 0 ? `Last done ${parts.join(' · ')}` : 'Logged';
}

function sumCost(logs: readonly LogRow[]): number {
  let total = 0;
  for (const log of logs) {
    if (log.cost != null && Number.isFinite(log.cost)) total += log.cost;
  }
  return total;
}

const ROW_PAD = 16;
// Every row's icon mirrors the People list avatar (40pt, 14pt gap), so all text on the page shares one column.
const BADGE = 40;
const BADGE_GAP = 14;
const TEXT_INSET = ROW_PAD + BADGE + BADGE_GAP;

// History rail: each dot centres on the first line of its entry's title (20pt line height).
const HISTORY_PAD_Y = 12;
const TITLE_LINE = 20;
const DOT = 12;
const DOT_TOP = HISTORY_PAD_Y + (TITLE_LINE - DOT) / 2;
const RAIL = 2;

type MaintenanceCardProps = {
  icon: string;
  iconColor: string;
  badgeStyle: StyleProp<ViewStyle>;
  title: string;
  favorite?: boolean;
  extraMeta?: string;
  procedures: readonly ProcedureRow[];
  latestByProcedure: ReadonlyMap<string, LogRow>;
  // Omit for the asset's own group: its head has nowhere to navigate to.
  onOpen?: () => void;
  onOpenProcedure: (procedureId?: string) => void;
  addAccessibilityLabel: string;
};

// One group in the Maintenance section: the asset's own procedures or one component's.
function MaintenanceCard({
  icon,
  iconColor,
  badgeStyle,
  title,
  favorite,
  extraMeta,
  procedures,
  latestByProcedure,
  onOpen,
  onOpenProcedure,
  addAccessibilityLabel,
}: MaintenanceCardProps) {
  const hasProcedures = procedures.length > 0;
  const meta = [hasProcedures ? countLabel(procedures.length, 'procedure', 'procedures') : 'No procedures yet', extraMeta]
    .filter(Boolean)
    .join(' · ');
  const head = (
    <>
      <View style={[styles.cardBadge, badgeStyle]}>
        <Icon source={icon} size={20} color={iconColor} />
      </View>
      <View style={styles.rowBody}>
        <Text style={styles.cardTitle}>{title}</Text>
        <Text style={[styles.cardMeta, hasProcedures ? null : styles.metaFaint]}>{meta}</Text>
      </View>
      {favorite ? <Icon source="star" size={16} color={colorsLight.primary} /> : null}
      {/* The card's only add-procedure control, in the same spot whether or not the group is empty. */}
      <Pressable
        onPress={() => onOpenProcedure()}
        hitSlop={8}
        style={styles.inlineAdd}
        accessibilityRole="button"
        accessibilityLabel={addAccessibilityLabel}
      >
        <Icon source="plus" size={16} color={colorsLight.primary} />
      </Pressable>
      {/* The spacer keeps the add button in the same column as on navigable cards. */}
      {onOpen ? <Icon source="chevron-right" size={18} color={colorsLight.textFaint} /> : <View style={styles.chevronSpacer} />}
    </>
  );

  return (
    <View style={styles.card}>
      {onOpen ? (
        <Pressable onPress={onOpen} style={styles.cardHead}>
          {head}
        </Pressable>
      ) : (
        <View style={styles.cardHead}>{head}</View>
      )}
      {hasProcedures ? (
        <View style={styles.well}>
          {procedures.map((procedure, index) => {
            const done = latestByProcedure.get(procedure.id);
            return (
              <View key={procedure.id}>
                {index > 0 ? <View style={[styles.divider, { marginLeft: TEXT_INSET }]} /> : null}
                <Pressable onPress={() => onOpenProcedure(procedure.id)} style={styles.wellRow}>
                  <View style={styles.cardIconSlot}>
                    <Icon source="wrench-outline" size={14} color={colorsLight.textFaint} />
                  </View>
                  <View style={styles.rowBody}>
                    <Text style={styles.wellTitle}>{procedure.title}</Text>
                    <Text style={[styles.wellMeta, done ? null : styles.metaFaint]}>{lastDoneText(done)}</Text>
                  </View>
                  <Icon source="chevron-right" size={16} color={colorsLight.textFaint} />
                </Pressable>
              </View>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

type HistoryProps = {
  logs: readonly LogRow[];
  assetId: string;
  assets: readonly Asset[];
  onOpenLog: (log: LogRow) => void;
};

// Newest-first log entries on a vertical rail, drawn on the page background so it never reads as
// another card list. Shows the latest few with a toggle for the rest.
function History({ logs, assetId, assets, onOpenLog }: HistoryProps) {
  const [expanded, setExpanded] = React.useState(false);
  // Month totals come from every log, so a month cut short by the preview still shows its full spend.
  const monthTotals = React.useMemo(() => {
    const totals = new Map<string, number>();
    for (const month of groupLogsByMonth(logs)) totals.set(month.key, sumCost(month.logs));
    return totals;
  }, [logs]);

  if (logs.length === 0) {
    return <Text style={styles.empty}>Nothing logged yet.</Text>;
  }

  const collapsible = logs.length > HISTORY_PREVIEW_COUNT;
  const visible = collapsible && !expanded ? logs.slice(0, HISTORY_PREVIEW_COUNT) : logs;
  const months = groupLogsByMonth(visible);

  return (
    <View style={styles.history}>
      {months.map((month, monthIndex) => {
        const total = monthTotals.get(month.key) ?? 0;
        return (
          <View key={month.key}>
            <View style={styles.monthRow}>
              <View style={styles.railSlot}>
                {monthIndex > 0 ? <View style={[styles.railLine, styles.railLineFull]} /> : null}
              </View>
              <View style={[styles.monthText, monthIndex === 0 ? styles.monthTextFirst : null]}>
                <Text style={styles.monthLabel}>{month.label.toUpperCase()}</Text>
                {total > 0 ? <Text style={styles.monthTotal}>{formatCost(total)}</Text> : null}
              </View>
            </View>
            {month.logs.map((entry, index) => {
              const isLatest = monthIndex === 0 && index === 0;
              const isLastShown = monthIndex === months.length - 1 && index === month.logs.length - 1;
              const date = monthDay(entry.date);
              const componentName =
                entry.assetId !== assetId ? assets.find((item) => item.id === entry.assetId)?.name : '';
              const facts = [formatCost(entry.cost), formatMeter(entry.meter)].filter(Boolean).join(' · ');
              const entryNote = entry.note?.trim();
              return (
                <Pressable key={entry.id} onPress={() => onOpenLog(entry)} style={styles.historyRow}>
                  <View style={styles.railSlot}>
                    {isLatest ? null : <View style={[styles.railLine, styles.railLineAbove]} />}
                    {isLastShown ? null : <View style={[styles.railLine, styles.railLineBelow]} />}
                    <View style={[styles.railDot, isLatest ? styles.railDotLatest : null]} />
                  </View>
                  <View style={styles.historyBody}>
                    <Text style={styles.historyTitle}>{entry.title}</Text>
                    {date || componentName || facts ? (
                      <View style={styles.historyMeta}>
                        {date ? <Text style={styles.historyDate}>{date}</Text> : null}
                        {componentName ? (
                          <View style={styles.componentPill}>
                            <Icon source="cube-outline" size={11} color={colorsLight.textMuted} />
                            <Text style={styles.componentPillText} numberOfLines={1}>
                              {componentName}
                            </Text>
                          </View>
                        ) : null}
                        {facts ? <Text style={styles.historyFacts}>{facts}</Text> : null}
                      </View>
                    ) : null}
                    {entryNote ? (
                      <Text style={styles.historyNote} numberOfLines={2}>
                        {entryNote}
                      </Text>
                    ) : null}
                  </View>
                  <View style={styles.historyChevron}>
                    <Icon source="chevron-right" size={18} color={colorsLight.textFaint} />
                  </View>
                </Pressable>
              );
            })}
          </View>
        );
      })}
      {collapsible ? (
        <Pressable
          onPress={() => setExpanded((value) => !value)}
          hitSlop={6}
          style={styles.seeAll}
          accessibilityRole="button"
        >
          <Text style={styles.seeAllLabel}>{expanded ? 'Show fewer' : `See all ${logs.length}`}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export default function AssetHubScreen({ navigation }: any) {
  const route = useRoute() as any;
  const assetId: string | undefined = route.params?.id;
  const [logTarget, setLogTarget] = React.useState<{ procedureId: string; id?: string } | null>(null);

  const { data, loading, error, refetch } = useQuery(ASSET_QUERY, {
    variables: { id: assetId! },
    skip: !assetId,
    fetchPolicy: 'cache-and-network',
  });
  const { data: listData, refetch: refetchAssets } = useQuery(ASSETS_QUERY, {
    fetchPolicy: 'cache-and-network',
  });
  const assets = React.useMemo(() => {
    const raw: AssetFields[] = listData?.assets ?? [];
    return raw.map(toAsset).filter((item): item is Asset => item !== null);
  }, [listData]);
  const procedureAssetIds = React.useMemo(() => {
    if (!assetId) return [];
    const ids = assets.filter((item) => item.parentId === assetId).map((item) => item.id);
    ids.unshift(assetId);
    return ids;
  }, [assets, assetId]);
  const { data: proceduresData, refetch: refetchProcedures } = useQuery(PROCEDURES_QUERY, {
    variables: { assetIds: procedureAssetIds },
    skip: !assetId,
    fetchPolicy: 'cache-and-network',
  });
  const timelineAssetIds = React.useMemo(
    () => (assetId ? descendantIds(assetId, assets) : []),
    [assetId, assets],
  );
  const { data: logsData, refetch: refetchLogs } = useQuery(ASSET_LOGS_QUERY, {
    variables: { assetIds: timelineAssetIds },
    skip: !assetId || timelineAssetIds.length === 0,
    fetchPolicy: 'cache-and-network',
  });

  useFocusEffect(
    React.useCallback(() => {
      if (!assetId) return;
      refetch();
      refetchAssets();
      refetchProcedures();
      if (timelineAssetIds.length > 0) refetchLogs();
    }, [assetId, refetch, refetchAssets, refetchProcedures, timelineAssetIds, refetchLogs]),
  );

  const raw = data?.asset as AssetFields | null | undefined;
  const asset = raw && isRealm(raw.realm) ? toAsset(raw) : null;
  const procedures: ProcedureRow[] = proceduresData?.proceduresForAssets ?? [];
  const logs: LogRow[] = logsData?.logsForAssets ?? [];
  const latestByProcedure = React.useMemo(() => {
    const map = new Map<string, LogRow>();
    for (const log of logs) {
      if (!map.has(log.procedureId)) map.set(log.procedureId, log);
    }
    return map;
  }, [logs]);

  if (!assetId) {
    return (
      <View style={styles.screen}>
        <NavBar title="" leading={<BackButton label="Cabinet" onPress={() => navigation.goBack()} />} />
        <View style={styles.center}>
          <Text style={styles.errorTitle}>Asset not found</Text>
        </View>
      </View>
    );
  }

  if (error) {
    return (
      <View style={styles.screen}>
        <NavBar title="" leading={<BackButton label="Cabinet" onPress={() => navigation.goBack()} />} />
        <View style={[styles.center, { padding: 16 }]}>
          <Text style={styles.errorTitle}>Failed to load asset</Text>
          <Text style={styles.muted}>{String((error as any).message)}</Text>
        </View>
      </View>
    );
  }

  if (loading && !asset) {
    return (
      <View style={styles.screen}>
        <NavBar title="" leading={<BackButton label="Cabinet" onPress={() => navigation.goBack()} />} />
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colorsLight.primary} />
        </View>
      </View>
    );
  }

  if (!asset) {
    return (
      <View style={styles.screen}>
        <NavBar title="" leading={<BackButton label="Cabinet" onPress={() => navigation.goBack()} />} />
        <View style={styles.center}>
          <Text style={styles.errorTitle}>Asset not found</Text>
        </View>
      </View>
    );
  }

  const parent = asset.parentId ? assets.find((item) => item.id === asset.parentId) : undefined;
  const isPlace = !asset.parentId;
  const backLabel = isPlace ? 'Cabinet' : (parent?.name ?? 'Back');
  const subtitle = isPlace ? realmLabel(asset.realm) : [parent?.name, realmLabel(asset.realm)].filter(Boolean).join(' · ');
  const children = assets
    .filter((item) => item.parentId === asset.id)
    .sort((a, b) => a.name.localeCompare(b.name));
  const ownProcedures = procedures.filter((procedure) => procedure.assetId === asset.id);
  const note = asset.note?.trim() ?? '';
  const lastLog = logs[0];
  const lastLogDate = lastLog ? formatHumanDate(lastLog.date ?? '') : '';
  const totalSpent = sumCost(logs);

  function openEdit() {
    navigation.push('Asset', { id: assetId });
  }
  function openProcedure(forAssetId: string, procedureId?: string) {
    navigation.push('Procedure', procedureId ? { assetId: forAssetId, id: procedureId } : { assetId: forAssetId });
  }
  function addComponent() {
    navigation.push('Asset', { parentId: asset!.id });
  }

  return (
    <View style={styles.screen}>
      <NavBar
        title={asset.name}
        leading={<BackButton label={backLabel} onPress={() => navigation.goBack()} />}
        trailing={<NavLink label="Edit" onPress={openEdit} bold />}
      />
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.header}>
          <View style={[styles.headerBadge, isPlace ? styles.placeBadge : styles.componentBadge]}>
            <Icon
              source={isPlace ? realmIcon(asset.realm) : 'cube-outline'}
              size={30}
              color={isPlace ? colorsLight.primary : colorsLight.textMuted}
            />
          </View>
          <View style={styles.headerBody}>
            <Text style={styles.name}>{asset.name}</Text>
            {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
          </View>
          {asset.favorite ? <Icon source="star" size={18} color={colorsLight.primary} /> : null}
        </View>

        {lastLogDate || totalSpent > 0 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipsRow}>
            {lastLogDate ? <KeyFactChip icon="history" label={`Last logged ${lastLogDate}`} tinted /> : null}
            {totalSpent > 0 ? <KeyFactChip icon="cash" label={`${formatCost(totalSpent)} spent`} /> : null}
          </ScrollView>
        ) : null}

        {note ? (
          <>
            <SectionHeading icon="note-text-outline" title="Note" first />
            <Pressable onPress={openEdit} style={styles.noteCard}>
              <Text style={styles.noteText} numberOfLines={NOTE_PREVIEW_LINES}>
                {note}
              </Text>
            </Pressable>
          </>
        ) : null}

        {/* Procedures grouped by what they apply to: the asset itself first, then each component. */}
        <SectionHeading icon="wrench-outline" title="Maintenance" first={!note} />
        <View style={styles.stack}>
          <MaintenanceCard
            icon={isPlace ? realmIcon(asset.realm) : 'cube-outline'}
            iconColor={isPlace ? colorsLight.primary : colorsLight.textMuted}
            badgeStyle={isPlace ? styles.placeBadge : styles.componentBadge}
            title="General"
            procedures={ownProcedures}
            latestByProcedure={latestByProcedure}
            onOpenProcedure={(procedureId) => openProcedure(asset.id, procedureId)}
            addAccessibilityLabel={`Add procedure to ${asset.name}`}
          />
          {children.map((child) => {
            const subComponents = assets.filter((item) => item.parentId === child.id).length;
            return (
              <MaintenanceCard
                key={child.id}
                icon="cube-outline"
                iconColor={colorsLight.textMuted}
                badgeStyle={styles.componentBadge}
                title={child.name}
                favorite={child.favorite}
                extraMeta={subComponents > 0 ? countLabel(subComponents, 'component', 'components') : undefined}
                procedures={procedures.filter((procedure) => procedure.assetId === child.id)}
                latestByProcedure={latestByProcedure}
                onOpen={() => navigation.push('AssetHub', { id: child.id })}
                onOpenProcedure={(procedureId) => openProcedure(child.id, procedureId)}
                addAccessibilityLabel={`Add procedure to ${child.name}`}
              />
            );
          })}
          <Pressable onPress={addComponent} style={styles.addComponent} accessibilityRole="button">
            <Icon source="plus" size={16} color={colorsLight.primary} />
            <Text style={styles.addComponentLabel}>Add component</Text>
          </Pressable>
        </View>

        {isPlace ? (
          <>
            <SectionHeading icon="history" title="History" count={logs.length} />
            <History
              logs={logs}
              assetId={asset.id}
              assets={assets}
              onOpenLog={(entry) => setLogTarget({ procedureId: entry.procedureId, id: entry.id })}
            />
          </>
        ) : null}
      </ScrollView>
      <LogModal
        visible={logTarget !== null}
        procedureId={logTarget?.procedureId ?? ''}
        logId={logTarget?.id}
        onDismiss={() => setLogTarget(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colorsLight.bg,
  },
  scroll: {
    paddingBottom: 60,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  muted: {
    fontFamily: fontFamily.regular,
    color: colorsLight.textMuted,
    marginTop: 12,
    textAlign: 'center',
  },
  errorTitle: {
    fontFamily: fontFamily.semibold,
    fontWeight: '600',
    fontSize: 16,
    color: colorsLight.text,
    textAlign: 'center',
  },

  // Header: same geometry as PersonHub (68pt avatar, 14pt gap)
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 20,
    paddingTop: 14,
    paddingBottom: 4,
  },
  headerBadge: {
    width: 68,
    height: 68,
    borderRadius: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerBody: {
    flex: 1,
    minWidth: 0,
  },
  name: {
    fontFamily: fontFamily.bold,
    fontWeight: '700',
    fontSize: 24,
    letterSpacing: -0.6,
    color: colorsLight.text,
    includeFontPadding: false,
  },
  subtitle: {
    fontFamily: fontFamily.medium,
    fontWeight: '500',
    fontSize: 14,
    color: colorsLight.textMuted,
    marginTop: 3,
    includeFontPadding: false,
  },
  chipsRow: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 20,
    paddingTop: 14,
    paddingBottom: 4,
  },
  placeBadge: {
    backgroundColor: colorsLight.primarySoft,
  },
  componentBadge: {
    backgroundColor: colorsLight.raised,
  },
  noteCard: {
    marginHorizontal: 16,
    padding: 16,
    borderRadius: radius.lg,
    backgroundColor: colorsLight.raised,
    borderWidth: 1,
    borderColor: colorsLight.borderStrong,
  },
  noteText: {
    fontFamily: fontFamily.regular,
    fontSize: 15,
    lineHeight: 22,
    color: colorsLight.text,
  },
  rowBody: {
    flex: 1,
    minWidth: 0,
  },
  metaFaint: {
    color: colorsLight.textFaint,
  },

  // Maintenance cards: shadowed like SummaryRow, plus a recessed well of procedures
  stack: {
    marginHorizontal: 16,
    gap: 10,
  },
  card: {
    backgroundColor: colorsLight.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colorsLight.border,
    overflow: 'hidden',
    ...shadows.card,
  },
  cardHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: BADGE_GAP,
    paddingVertical: 14,
    paddingHorizontal: ROW_PAD,
  },
  cardBadge: {
    width: BADGE,
    height: BADGE,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardIconSlot: {
    width: BADGE,
    alignItems: 'center',
  },
  cardTitle: {
    fontFamily: fontFamily.semibold,
    fontWeight: '600',
    fontSize: 16,
    letterSpacing: -0.2,
    color: colorsLight.text,
    includeFontPadding: false,
  },
  cardMeta: {
    fontFamily: fontFamily.medium,
    fontWeight: '500',
    fontSize: 13,
    color: colorsLight.textMuted,
    marginTop: 2,
    includeFontPadding: false,
  },
  chevronSpacer: {
    width: 18,
  },
  well: {
    backgroundColor: colorsLight.bg,
    borderTopWidth: 1,
    borderTopColor: colorsLight.border,
  },
  wellRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: BADGE_GAP,
    paddingVertical: 9,
    paddingHorizontal: ROW_PAD,
  },
  wellTitle: {
    fontFamily: fontFamily.medium,
    fontWeight: '500',
    fontSize: 14,
    color: colorsLight.text,
  },
  wellMeta: {
    fontFamily: fontFamily.regular,
    fontSize: 12,
    color: colorsLight.textMuted,
    marginTop: 1,
  },
  divider: {
    height: 1,
    backgroundColor: colorsLight.border,
  },
  inlineAdd: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: colorsLight.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addComponent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 14,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colorsLight.borderStrong,
  },
  addComponentLabel: {
    fontFamily: fontFamily.medium,
    fontWeight: '500',
    fontSize: 14,
    color: colorsLight.primary,
    includeFontPadding: false,
  },

  // History: open rail on the page background, rows aligned to the same text column as the cards
  history: {
    marginHorizontal: 16,
  },
  monthRow: {
    flexDirection: 'row',
    gap: BADGE_GAP,
    paddingHorizontal: ROW_PAD,
  },
  monthText: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 16,
    paddingBottom: 2,
  },
  monthTextFirst: {
    paddingTop: 2,
  },
  monthLabel: {
    fontFamily: fontFamily.semibold,
    fontWeight: '600',
    fontSize: 11,
    letterSpacing: 1,
    color: colorsLight.textMuted,
  },
  monthTotal: {
    fontFamily: fontFamily.semibold,
    fontWeight: '600',
    fontSize: 12,
    color: colorsLight.textMuted,
  },
  historyRow: {
    flexDirection: 'row',
    gap: BADGE_GAP,
    paddingHorizontal: ROW_PAD,
  },
  railSlot: {
    width: BADGE,
  },
  railLine: {
    position: 'absolute',
    left: (BADGE - RAIL) / 2,
    width: RAIL,
    backgroundColor: colorsLight.borderStrong,
  },
  railLineFull: {
    top: 0,
    bottom: 0,
  },
  railLineAbove: {
    top: 0,
    height: DOT_TOP,
  },
  railLineBelow: {
    top: DOT_TOP + DOT,
    bottom: 0,
  },
  railDot: {
    position: 'absolute',
    top: DOT_TOP,
    left: (BADGE - DOT) / 2,
    width: DOT,
    height: DOT,
    borderRadius: DOT / 2,
    borderWidth: 2,
    borderColor: colorsLight.borderStrong,
    backgroundColor: colorsLight.bg,
  },
  railDotLatest: {
    borderColor: colorsLight.primary,
    backgroundColor: colorsLight.primary,
  },
  historyBody: {
    flex: 1,
    minWidth: 0,
    paddingVertical: HISTORY_PAD_Y,
  },
  historyTitle: {
    fontFamily: fontFamily.semibold,
    fontWeight: '600',
    fontSize: 15,
    lineHeight: TITLE_LINE,
    letterSpacing: -0.1,
    color: colorsLight.text,
  },
  historyMeta: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    marginTop: 3,
  },
  historyDate: {
    fontFamily: fontFamily.medium,
    fontWeight: '500',
    fontSize: 13,
    color: colorsLight.textMuted,
  },
  componentPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    maxWidth: '100%',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: radius.pill,
    backgroundColor: colorsLight.raised,
  },
  componentPillText: {
    flexShrink: 1,
    fontFamily: fontFamily.medium,
    fontWeight: '500',
    fontSize: 12,
    color: colorsLight.textMuted,
  },
  historyFacts: {
    fontFamily: fontFamily.medium,
    fontWeight: '500',
    fontSize: 13,
    color: colorsLight.text,
  },
  historyNote: {
    fontFamily: fontFamily.regular,
    fontSize: 13,
    lineHeight: 18,
    color: colorsLight.textMuted,
    marginTop: 3,
  },
  historyChevron: {
    paddingTop: HISTORY_PAD_Y + (TITLE_LINE - 18) / 2,
  },
  seeAll: {
    alignSelf: 'flex-start',
    marginLeft: TEXT_INSET,
    paddingVertical: 6,
  },
  seeAllLabel: {
    fontFamily: fontFamily.medium,
    fontWeight: '500',
    fontSize: 14,
    color: colorsLight.primary,
  },

  empty: {
    marginHorizontal: 20,
    fontFamily: fontFamily.regular,
    fontSize: 15,
    color: colorsLight.textMuted,
  },
});
