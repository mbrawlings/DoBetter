import * as React from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { useMutation, useQuery } from '@apollo/client';
import { Icon, Text } from 'react-native-paper';
import ModeSwitch, { AppMode } from '../components/ModeSwitch';
import {
  CabinetShareButton,
  CabinetShareGate,
  CabinetShareLine,
  useCabinetShare,
} from '../components/MaintenanceShare';
import { ActionFab, NavBar, NavIconAction, PrimaryButton, SectionLabel } from '../components/ui';
import { ASSETS_QUERY, UPDATE_ASSET_MUTATION } from '../graphql/operations';
import { usePersistedState } from '../hooks/usePersistedState';
import { colorsLight, fontFamily, radius } from '../theme/theme';
import {
  Asset,
  DisplayRow,
  groupAssets,
  isRealm,
  realmIcon,
  realmLabel,
} from '../utils/asset';

const REALM_FILTERS = ['all', 'home', 'vehicle', 'trailer'] as const;
type RealmFilter = (typeof REALM_FILTERS)[number];
const FAVORITE_FILTERS = ['no', 'yes'] as const;
type FavoriteFilter = (typeof FAVORITE_FILTERS)[number];

type AssetFields = {
  id: string;
  name: string;
  realm: string;
  parentId?: string | null;
  note?: string | null;
  favorite?: boolean | null;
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

function filterLabel(filter: RealmFilter, count: number): string {
  switch (filter) {
    case 'all':
      return `All ${count}`;
    case 'home':
      return 'Home';
    case 'vehicle':
      return 'Vehicle';
    case 'trailer':
      return 'Trailer';
    default: {
      const _exhaustive: never = filter;
      return _exhaustive;
    }
  }
}

function matchesAsset(asset: Asset, realm: RealmFilter, favoritesOnly: boolean, query: string): boolean {
  if (realm !== 'all' && asset.realm !== realm) return false;
  if (favoritesOnly && !asset.favorite) return false;
  if (!query) return true;
  const haystack = `${asset.name} ${asset.note ?? ''}`.toLowerCase();
  return haystack.includes(query);
}

function searchRows(assets: Asset[], visibleIds: Set<string>): DisplayRow[] {
  const byId = new Map(assets.map((asset) => [asset.id, asset]));
  return assets
    .filter((asset) => visibleIds.has(asset.id))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((asset) => ({
      asset,
      depth: 0,
      parentName: asset.parentId ? (byId.get(asset.parentId)?.name ?? '') : '',
    }));
}

function rowSubtitle(row: DisplayRow): string {
  if (row.parentName) return row.parentName;
  if (row.depth === 0) return realmLabel(row.asset.realm);
  return '';
}

function countLabel(count: number, singular: string, plural: string): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

type AssetCard = { top: DisplayRow; nested: DisplayRow[] };

// groupAssets emits a depth-first walk, so each depth-0 row starts a new group.
// Search rows are all depth 0, so each becomes a group with nothing nested.
function toCards(rows: DisplayRow[]): AssetCard[] {
  const cards: AssetCard[] = [];
  for (const row of rows) {
    const last = cards[cards.length - 1];
    if (row.depth === 0 || !last) cards.push({ top: row, nested: [] });
    else last.nested.push(row);
  }
  return cards;
}

const ROW_PAD = 16;
// Same footprint as the People list's 40pt avatar and 14pt gap.
const BADGE_SIZE = 40;
const BADGE_GAP = 14;
// Where a top row's name starts; first-level components line up with it.
const TOP_TEXT_INSET = ROW_PAD + BADGE_SIZE + BADGE_GAP;
const BRANCH_STEP = 20;

// Depth 1 aligns with the parent's name. Deeper rows hang a branch arrow under their parent's name.
function nestedIndent(depth: number): number {
  return TOP_TEXT_INSET + Math.max(0, depth - 2) * BRANCH_STEP;
}

function directChildCount(rows: readonly DisplayRow[], parentId: string): number {
  let count = 0;
  for (const row of rows) {
    if (row.asset.parentId === parentId) count += 1;
  }
  return count;
}

// A nested row shows only when its place and every ancestor between them are open.
function nestedRowVisible(
  row: DisplayRow,
  rows: readonly DisplayRow[],
  topId: string,
  expandedIds: ReadonlySet<string>,
): boolean {
  if (!expandedIds.has(topId)) return false;
  let parentId = row.asset.parentId;
  while (parentId && parentId !== topId) {
    if (!expandedIds.has(parentId)) return false;
    parentId = rows.find((item) => item.asset.id === parentId)?.asset.parentId;
  }
  return true;
}

function ExpandToggle({ count, open, onPress }: { count: number; open: boolean; onPress: () => void }) {
  const label = countLabel(count, 'component', 'components');
  return (
    <Pressable
      onPress={onPress}
      hitSlop={8}
      style={styles.expandToggle}
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
      accessibilityLabel={open ? `Hide ${label}` : `Show ${label}`}
    >
      <Text style={styles.expandLabel}>{label}</Text>
      <Icon source={open ? 'chevron-up' : 'chevron-down'} size={16} color={colorsLight.primary} />
    </Pressable>
  );
}

function FavoriteToggle({ favorite, size, onPress }: { favorite: boolean; size: number; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={favorite ? 'Remove favorite' : 'Favorite'}
    >
      <Icon
        source={favorite ? 'star' : 'star-outline'}
        size={size}
        color={favorite ? colorsLight.primary : colorsLight.textFaint}
      />
    </Pressable>
  );
}

type RowProps = {
  row: DisplayRow;
  onPress: () => void;
  onToggleFavorite: () => void;
};

function TopRow({
  row,
  place,
  childCount,
  open,
  onPress,
  onToggleFavorite,
  onToggleExpanded,
}: RowProps & {
  place: string;
  childCount: number;
  open: boolean;
  onToggleExpanded: () => void;
}) {
  const placeLine = place || childCount > 0;
  return (
    <View style={styles.topRow}>
      <View style={styles.rowMain}>
        <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={row.asset.name}>
          <View style={styles.realmBadge}>
            <Icon source={realmIcon(row.asset.realm)} size={20} color={colorsLight.primary} />
          </View>
        </Pressable>
        <View style={styles.rowBody}>
          <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={row.asset.name}>
            <Text style={styles.topName} numberOfLines={2}>
              {row.asset.name}
            </Text>
          </Pressable>
          {placeLine ? (
            <View style={styles.subtitleRow}>
              {place ? (
                <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={row.asset.name}>
                  <Text style={[styles.rowSubtitle, styles.placeLabel]} numberOfLines={1}>
                    {place}
                  </Text>
                </Pressable>
              ) : null}
              {place && childCount > 0 ? <Text style={styles.rowSubtitle}> · </Text> : null}
              {childCount > 0 ? <ExpandToggle count={childCount} open={open} onPress={onToggleExpanded} /> : null}
            </View>
          ) : null}
        </View>
      </View>
      <FavoriteToggle favorite={row.asset.favorite} size={20} onPress={onToggleFavorite} />
    </View>
  );
}

function NestedRow({
  row,
  childCount,
  open,
  onPress,
  onToggleFavorite,
  onToggleExpanded,
}: RowProps & { childCount: number; open: boolean; onToggleExpanded: () => void }) {
  const deep = row.depth >= 2;
  return (
    <View style={[styles.nestedRow, { paddingLeft: nestedIndent(row.depth) }]}>
      <View style={styles.rowMain}>
        {deep ? <Icon source="subdirectory-arrow-right" size={14} color={colorsLight.textFaint} /> : null}
        <View style={styles.rowBody}>
          <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={row.asset.name}>
            <Text style={[styles.nestedName, deep ? styles.nestedNameDeep : null]} numberOfLines={2}>
              {row.asset.name}
            </Text>
          </Pressable>
          {childCount > 0 ? (
            <View style={styles.nestedExpand}>
              <ExpandToggle count={childCount} open={open} onPress={onToggleExpanded} />
            </View>
          ) : null}
        </View>
      </View>
      <FavoriteToggle favorite={row.asset.favorite} size={18} onPress={onToggleFavorite} />
    </View>
  );
}

export default function CabinetScreen({ onModeChange }: { onModeChange: (mode: AppMode) => void }) {
  const navigation = useNavigation();
  const { data, loading, error, refetch } = useQuery(ASSETS_QUERY, {
    fetchPolicy: 'cache-and-network',
  });
  const share = useCabinetShare();
  const [updateAsset] = useMutation(UPDATE_ASSET_MUTATION);
  const pendingIds = React.useRef(new Set<string>());

  const assets = React.useMemo(() => {
    const raw: AssetFields[] = data?.assets ?? [];
    return raw.map(toAsset).filter((asset): asset is Asset => asset !== null);
  }, [data]);

  const [expandedIds, setExpandedIds] = React.useState<ReadonlySet<string>>(() => new Set());

  useFocusEffect(
    React.useCallback(() => {
      setExpandedIds(new Set());
      refetch();
      share.refetch();
    }, [refetch, share.refetch]),
  );

  function toggleExpanded(id: string) {
    setExpandedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const [searchQuery, setSearchQuery] = React.useState('');
  const [realmFilter, setRealmFilter] = usePersistedState<RealmFilter>(
    'dobetter.pref.cabinet.realm',
    'all',
    REALM_FILTERS,
  );
  const [favoriteFilter, setFavoriteFilter] = usePersistedState<FavoriteFilter>(
    'dobetter.pref.cabinet.favorites',
    'no',
    FAVORITE_FILTERS,
  );

  const favoritesOnly = favoriteFilter === 'yes';
  const q = searchQuery.trim().toLowerCase();
  const visibleIds = new Set(
    assets.filter((asset) => matchesAsset(asset, realmFilter, favoritesOnly, q)).map((asset) => asset.id),
  );
  const rows = q ? searchRows(assets, visibleIds) : groupAssets(assets, visibleIds);

  function gotoNew() {
    (navigation as any).navigate('Asset' as never);
  }
  function gotoAsset(id: string) {
    (navigation as any).navigate('AssetHub' as never, { id } as never);
  }
  function gotoAccount() {
    (navigation as any).navigate('Account' as never);
  }

  async function toggleFavorite(asset: Asset) {
    if (pendingIds.current.has(asset.id)) return;
    pendingIds.current.add(asset.id);
    try {
      await updateAsset({
        variables: { id: asset.id, input: { favorite: !asset.favorite } },
        refetchQueries: ['Assets'],
      });
    } finally {
      pendingIds.current.delete(asset.id);
    }
  }

  const Header = (
    <NavBar
      title="Cabinet"
      large
      trailing={
        <View style={styles.headerActions}>
          {share.settled && !share.hideShare ? (
            <CabinetShareButton onPress={share.openSheet} shared={share.shared} />
          ) : null}
          <NavIconAction icon="account-circle-outline" onPress={gotoAccount} accessibilityLabel="Account" />
        </View>
      }
    />
  );

  if (!share.settled) {
    return (
      <View style={styles.screen}>
        {Header}
        <ModeSwitch value="maintenance" onChange={onModeChange} />
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colorsLight.primary} />
        </View>
        {share.dialogs}
      </View>
    );
  }

  if (share.failed) {
    return (
      <View style={styles.screen}>
        {Header}
        <ModeSwitch value="maintenance" onChange={onModeChange} />
        <View style={[styles.center, { padding: 16 }]}>
          <Icon source="alert-circle-outline" size={48} color={colorsLight.danger} />
          <Text style={styles.errorTitle}>Something went wrong</Text>
          <Text style={styles.errorBody}>{String(share.queryError?.message ?? 'Could not load sharing.')}</Text>
          <PrimaryButton label="Try again" onPress={() => share.refetch()} style={{ marginTop: 16 }} />
        </View>
        {share.dialogs}
      </View>
    );
  }

  if (share.incoming) {
    return (
      <View style={styles.screen}>
        {Header}
        <ModeSwitch value="maintenance" onChange={onModeChange} />
        <CabinetShareGate
          invite={share.incoming}
          busy={share.busy}
          error={share.formError}
          onJoin={() => {
            void share.onJoin();
          }}
          onMerge={() => {
            void share.onMerge();
          }}
          onDelete={share.askDelete}
          onDecline={() => {
            void share.onDecline();
          }}
        />
        {share.dialogs}
      </View>
    );
  }

  if (error) {
    return (
      <View style={styles.screen}>
        {Header}
        <ModeSwitch value="maintenance" onChange={onModeChange} />
        <View style={[styles.center, { padding: 16 }]}>
          <Icon source="alert-circle-outline" size={48} color={colorsLight.danger} />
          <Text style={styles.errorTitle}>Something went wrong</Text>
          <Text style={styles.errorBody}>{String((error as any).message)}</Text>
        </View>
        {share.dialogs}
      </View>
    );
  }

  const showInitialLoading = loading && assets.length === 0;
  const showEmpty = !loading && assets.length === 0;

  return (
    <View style={styles.screen}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={
          <RefreshControl
            refreshing={loading}
            onRefresh={() => {
              refetch();
              share.refetch();
            }}
            tintColor={colorsLight.primary}
          />
        }
      >
        {Header}
        <ModeSwitch value="maintenance" onChange={onModeChange} />
        {share.lineLabel ? <CabinetShareLine label={share.lineLabel} onPress={share.openSheet} /> : null}

        {!showEmpty ? (
          <>
            <View style={styles.searchWrap}>
              <View style={styles.searchBar}>
                <Icon source="magnify" size={18} color={colorsLight.textMuted} />
                <TextInput
                  value={searchQuery}
                  onChangeText={setSearchQuery}
                  placeholder="Search assets and notes"
                  placeholderTextColor={colorsLight.textMuted}
                  style={styles.searchInput}
                />
                {searchQuery.length > 0 ? (
                  <Pressable onPress={() => setSearchQuery('')} hitSlop={8} accessibilityLabel="Clear search">
                    <Icon source="close-circle" size={18} color={colorsLight.textMuted} />
                  </Pressable>
                ) : null}
              </View>
            </View>

            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipsRow}>
              {REALM_FILTERS.map((filter) => {
                const selected = realmFilter === filter;
                return (
                  <Pressable
                    key={filter}
                    onPress={() => setRealmFilter(filter)}
                    style={[styles.filterChip, selected ? styles.filterChipSelected : styles.filterChipDefault]}
                  >
                    <Text style={[styles.filterChipLabel, { color: selected ? colorsLight.surface : colorsLight.text }]}>
                      {filterLabel(filter, assets.length)}
                    </Text>
                  </Pressable>
                );
              })}
              <Pressable
                onPress={() => setFavoriteFilter(favoritesOnly ? 'no' : 'yes')}
                style={[styles.filterChip, favoritesOnly ? styles.filterChipSelected : styles.filterChipDefault]}
                accessibilityLabel="Favorites"
                accessibilityState={{ selected: favoritesOnly }}
              >
                <Text style={[styles.filterChipLabel, { color: favoritesOnly ? colorsLight.surface : colorsLight.text }]}>
                  Favorites
                </Text>
              </Pressable>
            </ScrollView>
          </>
        ) : null}

        {showInitialLoading ? (
          <View style={styles.center}>
            <ActivityIndicator size="large" color={colorsLight.primary} />
            <Text style={styles.loadingText}>Loading…</Text>
          </View>
        ) : showEmpty ? (
          <EmptyState onAdd={gotoNew} />
        ) : (
          <>
            <SectionLabel>{`Assets · ${rows.length}`}</SectionLabel>
            {rows.length === 0 ? (
              <View style={styles.emptyFiltered}>
                <Text style={styles.emptyFilteredText}>
                  {q
                    ? `No results for "${searchQuery.trim()}"`
                    : favoritesOnly
                      ? 'No favorite assets in this view.'
                      : 'No assets in this realm.'}
                </Text>
              </View>
            ) : (
              <View style={styles.listGroup}>
                {toCards(rows).map((card, index) => {
                  const topId = card.top.asset.id;
                  const childCount = directChildCount(card.nested, topId);
                  const open = expandedIds.has(topId);
                  const visibleNested = card.nested.filter((row) =>
                    nestedRowVisible(row, card.nested, topId, expandedIds),
                  );
                  return (
                    <View key={topId}>
                      {index > 0 ? <View style={styles.divider} /> : null}
                      <TopRow
                        row={card.top}
                        place={rowSubtitle(card.top)}
                        childCount={childCount}
                        open={open}
                        onPress={() => gotoAsset(topId)}
                        onToggleFavorite={() => toggleFavorite(card.top.asset)}
                        onToggleExpanded={() => toggleExpanded(topId)}
                      />
                      {visibleNested.length > 0 ? (
                        <View style={styles.well}>
                          {visibleNested.map((row, nestedIndex) => {
                            const nestedChildCount = directChildCount(card.nested, row.asset.id);
                            return (
                              <View key={row.asset.id}>
                                {nestedIndex > 0 ? (
                                  <View style={[styles.divider, { marginLeft: nestedIndent(row.depth) }]} />
                                ) : null}
                                <NestedRow
                                  row={row}
                                  childCount={nestedChildCount}
                                  open={expandedIds.has(row.asset.id)}
                                  onPress={() => gotoAsset(row.asset.id)}
                                  onToggleFavorite={() => toggleFavorite(row.asset)}
                                  onToggleExpanded={() => toggleExpanded(row.asset.id)}
                                />
                              </View>
                            );
                          })}
                        </View>
                      ) : null}
                    </View>
                  );
                })}
              </View>
            )}
          </>
        )}

        <View style={{ height: 100 }} />
      </ScrollView>

      <ActionFab
        accessibilityLabel="Add asset"
        actions={[{ key: 'add', label: 'Add asset', icon: 'plus', onPress: gotoNew }]}
      />
      {share.dialogs}
    </View>
  );
}

function EmptyState({ onAdd }: { onAdd: () => void }) {
  return (
    <View style={styles.empty}>
      <View style={styles.emptyMedallion}>
        <Icon source="archive-outline" size={56} color={colorsLight.primary} />
      </View>
      <Text style={styles.emptyTitle}>Your cabinet</Text>
      <Text style={styles.emptySubtitle}>
        Add a home, vehicle, or trailer. A component is just another asset under a parent, and it keeps that realm.
      </Text>
      <PrimaryButton label="Add an asset" onPress={onAdd} style={{ alignSelf: 'center' }} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colorsLight.bg,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  scroll: {
    paddingBottom: 16,
  },
  searchWrap: {
    paddingTop: 4,
    paddingHorizontal: 16,
    paddingBottom: 12,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colorsLight.raised,
    borderRadius: radius.md,
    paddingVertical: 11,
    paddingHorizontal: 14,
  },
  searchInput: {
    flex: 1,
    fontFamily: fontFamily.regular,
    fontSize: 16,
    color: colorsLight.text,
    paddingVertical: 0,
    margin: 0,
    includeFontPadding: false,
  },
  chipsRow: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 16,
    paddingBottom: 4,
  },
  filterChip: {
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  filterChipDefault: {
    backgroundColor: colorsLight.surface,
    borderColor: colorsLight.border,
  },
  filterChipSelected: {
    backgroundColor: colorsLight.text,
    borderColor: colorsLight.text,
  },
  filterChipLabel: {
    fontFamily: fontFamily.medium,
    fontWeight: '500',
    fontSize: 13,
    includeFontPadding: false,
  },
  listGroup: {
    marginHorizontal: 16,
    backgroundColor: colorsLight.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colorsLight.border,
    overflow: 'hidden',
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 12,
    paddingHorizontal: ROW_PAD,
  },
  realmBadge: {
    width: BADGE_SIZE,
    height: BADGE_SIZE,
    borderRadius: BADGE_SIZE / 2,
    backgroundColor: colorsLight.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  well: {
    backgroundColor: colorsLight.bg,
    borderTopWidth: 1,
    borderTopColor: colorsLight.border,
  },
  nestedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
    paddingRight: ROW_PAD,
  },
  divider: {
    height: 1,
    backgroundColor: colorsLight.border,
  },
  rowMain: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: BADGE_GAP,
  },
  rowBody: {
    flex: 1,
    minWidth: 0,
  },
  topName: {
    fontFamily: fontFamily.semibold,
    fontWeight: '600',
    fontSize: 15,
    color: colorsLight.text,
    letterSpacing: -0.1,
    includeFontPadding: false,
  },
  subtitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 1,
  },
  rowSubtitle: {
    fontFamily: fontFamily.medium,
    fontWeight: '500',
    fontSize: 13,
    color: colorsLight.textMuted,
    includeFontPadding: false,
  },
  placeLabel: {
    flexShrink: 1,
  },
  expandToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    flexShrink: 0,
  },
  expandLabel: {
    fontFamily: fontFamily.medium,
    fontWeight: '500',
    fontSize: 13,
    color: colorsLight.primary,
    includeFontPadding: false,
  },
  nestedExpand: {
    alignSelf: 'flex-start',
    marginTop: 2,
  },
  nestedName: {
    minWidth: 0,
    fontFamily: fontFamily.medium,
    fontWeight: '500',
    fontSize: 15,
    color: colorsLight.text,
    includeFontPadding: false,
  },
  nestedNameDeep: {
    fontFamily: fontFamily.regular,
    fontWeight: '400',
    fontSize: 14,
    color: colorsLight.textMuted,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 80,
  },
  errorTitle: {
    marginTop: 12,
    fontFamily: fontFamily.semibold,
    fontWeight: '600',
    fontSize: 16,
    color: colorsLight.text,
  },
  errorBody: {
    marginTop: 4,
    fontFamily: fontFamily.regular,
    color: colorsLight.textMuted,
    textAlign: 'center',
  },
  loadingText: {
    marginTop: 12,
    fontFamily: fontFamily.regular,
    color: colorsLight.textMuted,
  },
  empty: {
    alignItems: 'center',
    paddingTop: 80,
    paddingHorizontal: 32,
  },
  emptyMedallion: {
    width: 120,
    height: 120,
    borderRadius: 60,
    backgroundColor: colorsLight.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 24,
  },
  emptyTitle: {
    fontFamily: fontFamily.bold,
    fontWeight: '700',
    fontSize: 24,
    letterSpacing: -0.5,
    color: colorsLight.text,
    marginBottom: 8,
    textAlign: 'center',
    includeFontPadding: false,
  },
  emptySubtitle: {
    fontFamily: fontFamily.regular,
    fontSize: 15,
    color: colorsLight.textMuted,
    lineHeight: 22,
    maxWidth: 300,
    marginBottom: 28,
    textAlign: 'center',
  },
  emptyFiltered: {
    paddingTop: 40,
    alignItems: 'center',
  },
  emptyFilteredText: {
    fontFamily: fontFamily.regular,
    color: colorsLight.textMuted,
  },
});
