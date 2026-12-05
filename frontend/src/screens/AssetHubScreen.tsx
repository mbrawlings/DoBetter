import * as React from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Icon, Text } from 'react-native-paper';
import { useFocusEffect, useRoute } from '@react-navigation/native';
import { useQuery } from '@apollo/client';
import { formatHumanDate } from '../components/inputs/DateInput';
import LogModal from '../components/modals/LogModal';
import { BackButton, KeyFactChip, NavBar, NavLink, SectionLabel } from '../components/ui';
import { ASSET_LOGS_QUERY, ASSET_QUERY, ASSETS_QUERY, PROCEDURES_QUERY } from '../graphql/operations';
import { colorsLight, fontFamily, radius, shadows } from '../theme/theme';
import { Asset, descendantIds, isRealm, realmIcon, realmLabel } from '../utils/asset';
import { dayOfMonth, formatCost, formatMeter, groupLogsByMonth } from '../utils/log';

const NOTE_PREVIEW_LINES = 4;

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

function EmptyState({ text, actionLabel, onPress }: { text: string; actionLabel?: string; onPress?: () => void }) {
  return (
    <View style={styles.empty}>
      <Text style={styles.emptyText}>{text}</Text>
      {actionLabel && onPress ? (
        <Pressable onPress={onPress} hitSlop={6} style={styles.emptyAdd} accessibilityRole="button">
          <Icon source="plus" size={16} color={colorsLight.primary} />
          <Text style={styles.emptyAddLabel}>{actionLabel}</Text>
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
  const months = groupLogsByMonth(logs);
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
            <SectionLabel>Note</SectionLabel>
            <Pressable onPress={openEdit} style={styles.noteCard}>
              <Text style={styles.noteText} numberOfLines={NOTE_PREVIEW_LINES}>
                {note}
              </Text>
            </Pressable>
          </>
        ) : null}

        <SectionLabel
          action={ownProcedures.length > 0 ? { label: 'Add', onPress: () => openProcedure(asset.id) } : undefined}
        >
          {ownProcedures.length > 0 ? `Procedures · ${ownProcedures.length}` : 'Procedures'}
        </SectionLabel>
        {ownProcedures.length === 0 ? (
          <EmptyState
            text="No procedures yet."
            actionLabel="Add a procedure"
            onPress={() => openProcedure(asset.id)}
          />
        ) : (
          <View style={styles.listGroup}>
            {ownProcedures.map((procedure, index) => {
              const done = latestByProcedure.get(procedure.id);
              return (
                <Pressable
                  key={procedure.id}
                  onPress={() => openProcedure(asset.id, procedure.id)}
                  style={[styles.row, index < ownProcedures.length - 1 ? styles.rowDivider : null]}
                >
                  <View style={styles.listIconSlot}>
                    <Icon source="wrench-outline" size={20} color={colorsLight.textMuted} />
                  </View>
                  <View style={styles.rowBody}>
                    <Text style={styles.rowTitle}>{procedure.title}</Text>
                    <Text style={[styles.rowMeta, done ? null : styles.rowMetaFaint]}>{lastDoneText(done)}</Text>
                  </View>
                  <Icon source="chevron-right" size={18} color={colorsLight.textFaint} />
                </Pressable>
              );
            })}
          </View>
        )}

        {isPlace ? (
          <>
            <SectionLabel>{logs.length > 0 ? `Timeline · ${logs.length}` : 'Timeline'}</SectionLabel>
            {months.length === 0 ? (
              <EmptyState text="Nothing logged yet." />
            ) : (
              <View style={styles.listGroup}>
                {months.map((month, monthIndex) => {
                  const monthTotal = sumCost(month.logs);
                  return (
                    <View key={month.key}>
                      <View style={[styles.monthBand, monthIndex > 0 ? styles.monthBandSeparated : null]}>
                        <Text style={styles.monthLabel}>{month.label.toUpperCase()}</Text>
                        {monthTotal > 0 ? <Text style={styles.monthTotal}>{formatCost(monthTotal)}</Text> : null}
                      </View>
                      {month.logs.map((entry, index) => {
                        const componentName =
                          entry.assetId !== asset.id ? assets.find((item) => item.id === entry.assetId)?.name : '';
                        const facts = [formatCost(entry.cost), formatMeter(entry.meter)].filter(Boolean).join(' · ');
                        const entryNote = entry.note?.trim();
                        return (
                          <Pressable
                            key={entry.id}
                            onPress={() => setLogTarget({ procedureId: entry.procedureId, id: entry.id })}
                            style={[styles.timelineRow, index < month.logs.length - 1 ? styles.rowDivider : null]}
                          >
                            <View style={styles.dayBadge}>
                              <Text style={styles.dayText}>{dayOfMonth(entry.date) || '–'}</Text>
                            </View>
                            <View style={styles.rowBody}>
                              <Text style={styles.rowTitle}>{entry.title}</Text>
                              {componentName || facts ? (
                                <View style={styles.timelineMeta}>
                                  {componentName ? (
                                    <View style={styles.componentPill}>
                                      <Icon source="cube-outline" size={11} color={colorsLight.textMuted} />
                                      <Text style={styles.componentPillText} numberOfLines={1}>
                                        {componentName}
                                      </Text>
                                    </View>
                                  ) : null}
                                  {facts ? <Text style={styles.timelineFacts}>{facts}</Text> : null}
                                </View>
                              ) : null}
                              {entryNote ? (
                                <Text style={styles.timelineNote} numberOfLines={2}>
                                  {entryNote}
                                </Text>
                              ) : null}
                            </View>
                            <Icon source="chevron-right" size={18} color={colorsLight.textFaint} />
                          </Pressable>
                        );
                      })}
                    </View>
                  );
                })}
              </View>
            )}
          </>
        ) : null}

        <SectionLabel action={children.length > 0 ? { label: 'Add', onPress: addComponent } : undefined}>
          {children.length > 0 ? `Components · ${children.length}` : 'Components'}
        </SectionLabel>
        {children.length === 0 ? (
          <EmptyState
            text={isPlace ? 'No components yet.' : 'No components yet. A component inherits this realm.'}
            actionLabel="Add a component"
            onPress={addComponent}
          />
        ) : (
          <View style={styles.stack}>
            {children.map((child) => {
              const childProcedures = procedures.filter((procedure) => procedure.assetId === child.id);
              const subComponents = assets.filter((item) => item.parentId === child.id).length;
              const hasProcedures = childProcedures.length > 0;
              const childMeta = [
                hasProcedures ? countLabel(childProcedures.length, 'procedure', 'procedures') : 'No procedures yet',
                subComponents > 0 ? countLabel(subComponents, 'component', 'components') : '',
              ]
                .filter(Boolean)
                .join(' · ');
              return (
                <View key={child.id} style={styles.card}>
                  <Pressable onPress={() => navigation.push('AssetHub', { id: child.id })} style={styles.cardHead}>
                    <View style={[styles.cardBadge, styles.componentBadge]}>
                      <Icon source="cube-outline" size={20} color={colorsLight.textMuted} />
                    </View>
                    <View style={styles.rowBody}>
                      <Text style={styles.cardTitle}>{child.name}</Text>
                      <Text style={[styles.cardMeta, hasProcedures ? null : styles.rowMetaFaint]}>{childMeta}</Text>
                    </View>
                    {child.favorite ? <Icon source="star" size={16} color={colorsLight.primary} /> : null}
                    {hasProcedures ? null : (
                      // Empty component: a compact add button instead of a well holding only "Add procedure".
                      <Pressable
                        onPress={() => openProcedure(child.id)}
                        hitSlop={8}
                        style={styles.inlineAdd}
                        accessibilityRole="button"
                        accessibilityLabel={`Add procedure to ${child.name}`}
                      >
                        <Icon source="plus" size={16} color={colorsLight.primary} />
                      </Pressable>
                    )}
                    <Icon source="chevron-right" size={18} color={colorsLight.textFaint} />
                  </Pressable>
                  {hasProcedures ? (
                    <View style={styles.well}>
                      {childProcedures.map((procedure) => {
                        const done = latestByProcedure.get(procedure.id);
                        return (
                          <View key={procedure.id}>
                            <Pressable onPress={() => openProcedure(child.id, procedure.id)} style={styles.wellRow}>
                              <View style={styles.cardIconSlot}>
                                <Icon source="wrench-outline" size={14} color={colorsLight.textFaint} />
                              </View>
                              <View style={styles.rowBody}>
                                <Text style={styles.wellTitle}>{procedure.title}</Text>
                                <Text style={[styles.wellMeta, done ? null : styles.rowMetaFaint]}>
                                  {lastDoneText(done)}
                                </Text>
                              </View>
                              <Icon source="chevron-right" size={16} color={colorsLight.textFaint} />
                            </Pressable>
                            <View style={[styles.divider, { marginLeft: TEXT_INSET }]} />
                          </View>
                        );
                      })}
                      <Pressable
                        onPress={() => openProcedure(child.id)}
                        style={styles.wellRow}
                        accessibilityRole="button"
                        accessibilityLabel={`Add procedure to ${child.name}`}
                      >
                        <View style={styles.cardIconSlot}>
                          <Icon source="plus" size={16} color={colorsLight.primary} />
                        </View>
                        <Text style={styles.addLabel}>Add procedure</Text>
                      </Pressable>
                    </View>
                  ) : null}
                </View>
              );
            })}
          </View>
        )}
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

  // Grouped list: same as the People list (flat card, full-width dividers)
  listGroup: {
    marginHorizontal: 16,
    backgroundColor: colorsLight.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colorsLight.border,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: BADGE_GAP,
    paddingVertical: 12,
    paddingHorizontal: ROW_PAD,
  },
  rowDivider: {
    borderBottomWidth: 1,
    borderBottomColor: colorsLight.border,
  },
  listIconSlot: {
    width: BADGE,
    alignItems: 'center',
  },
  rowBody: {
    flex: 1,
    minWidth: 0,
  },
  rowTitle: {
    fontFamily: fontFamily.semibold,
    fontWeight: '600',
    fontSize: 15,
    letterSpacing: -0.1,
    color: colorsLight.text,
    includeFontPadding: false,
  },
  rowMeta: {
    fontFamily: fontFamily.medium,
    fontWeight: '500',
    fontSize: 13,
    color: colorsLight.textMuted,
    marginTop: 1,
    includeFontPadding: false,
  },
  rowMetaFaint: {
    color: colorsLight.textFaint,
  },

  // Component cards: shadowed like SummaryRow, plus a recessed well of procedures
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
  addLabel: {
    flex: 1,
    fontFamily: fontFamily.medium,
    fontWeight: '500',
    fontSize: 14,
    color: colorsLight.primary,
  },

  // Timeline
  monthBand: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 7,
    paddingHorizontal: ROW_PAD,
    backgroundColor: colorsLight.raised,
  },
  monthBandSeparated: {
    borderTopWidth: 1,
    borderTopColor: colorsLight.border,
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
  timelineRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: BADGE_GAP,
    paddingVertical: 12,
    paddingHorizontal: ROW_PAD,
  },
  dayBadge: {
    width: BADGE,
    height: BADGE,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colorsLight.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayText: {
    fontFamily: fontFamily.semibold,
    fontWeight: '600',
    fontSize: 15,
    color: colorsLight.text,
  },
  timelineMeta: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    marginTop: 3,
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
  timelineFacts: {
    fontFamily: fontFamily.medium,
    fontWeight: '500',
    fontSize: 13,
    color: colorsLight.text,
  },
  timelineNote: {
    fontFamily: fontFamily.regular,
    fontSize: 13,
    lineHeight: 18,
    color: colorsLight.textMuted,
    marginTop: 3,
  },

  // Empty states: same text and "+ Add" link as Moments, left-aligned under the section label
  empty: {
    marginHorizontal: 24,
    alignItems: 'flex-start',
    gap: 4,
  },
  emptyText: {
    fontFamily: fontFamily.regular,
    fontSize: 15,
    color: colorsLight.textMuted,
  },
  emptyAdd: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 6,
  },
  emptyAddLabel: {
    fontFamily: fontFamily.medium,
    fontWeight: '500',
    fontSize: 14,
    color: colorsLight.primary,
    includeFontPadding: false,
  },
});
