import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { BottomAdSlot } from '@/components/BottomAdSlot';
import { recordMeaningfulTap } from '@/lib/interstitial';
import { BrandHeader } from '@/components/BrandHeader';
import { DateField } from '@/components/DateField';
import { Icon } from '@/components/Icon';
import { NewsCard } from '@/components/NewsCard';
import { ScreenDisclaimer } from '@/components/ScreenDisclaimer';
import { useTheme } from '@/components/useTheme';
import { getDay, getIndex, mapPool, subscribeFeedRefresh } from '@/lib/feed';
import { localDateInputValue, rangeForTimeframe, searchItems, sourceNames, TIMEFRAMES, type Timeframe } from '@/lib/search';
import { orderedStories, SEARCH_AFTER_TODAY_LIMIT, TODAY_STORY_LIMIT } from '@/lib/today';
import { CONTENT_TYPES, filterLabel, type FeedItem, type TypeFilter } from '@/lib/types';
import { serifFamily } from '@/constants/theme';

const FILTERS: TypeFilter[] = ['all', ...CONTENT_TYPES];

export default function SearchScreen() {
  const theme = useTheme();
  const [archive, setArchive] = useState<FeedItem[]>([]);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<TypeFilter>('all');
  const [source, setSource] = useState<string | null>(null);
  const [timeframe, setTimeframe] = useState<Timeframe>('any');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (force: boolean) => {
    // Every day listed in the index, not only the stories already shown on Latest.
    // getIndex and getDay ask the network first, then the saved copy.
    const index = await getIndex(force);
    const days = await mapPool(index.days, 4, (date) => getDay(date, force));
    // orderedStories starts with the Latest 15 (pinned first when set), then the rest.
    setArchive(orderedStories(days, index.pinned ?? null).map((entry) => entry.item));
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        await load(false);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Search could not load the archive.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [load]);

  useEffect(() => {
    return subscribeFeedRefresh(() => {
      void load(true).catch((err) => {
        setError(err instanceof Error ? err.message : 'Search could not load the archive.');
      });
    });
  }, [load]);

  const onRefresh = useCallback(async () => {
    void recordMeaningfulTap();
    setRefreshing(true);
    setError(null);
    try {
      await load(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Search could not load the archive.');
    } finally {
      setRefreshing(false);
    }
  }, [load]);

  const browsing = query.trim().length > 0 || filter !== 'all' || timeframe !== 'any' || source != null;
  const results = useMemo(
    () =>
      browsing
        ? searchItems(archive, query, filter, rangeForTimeframe(timeframe, Date.now(), fromDate, toDate), source)
        : archive.slice(TODAY_STORY_LIMIT, TODAY_STORY_LIMIT + SEARCH_AFTER_TODAY_LIMIT),
    [archive, browsing, filter, fromDate, query, source, timeframe, toDate],
  );
  const sources = useMemo(() => sourceNames(archive), [archive]);
  const showOlderNote = !loading && !error && !browsing && archive.length <= TODAY_STORY_LIMIT;

  function chooseTimeframe(next: Timeframe) {
    setTimeframe(next);
    if (next === 'custom') {
      const now = Date.now();
      setFromDate((current) => current || localDateInputValue(now - 7 * 24 * 60 * 60 * 1000));
      setToDate((current) => current || localDateInputValue(now));
    }
  }

  return (
    <View style={[styles.screen, { backgroundColor: theme.background }]}>
      <BrandHeader title="Search" subtitle="Titles, summaries, and sources." />
      {showOlderNote ? (
        <Text style={[styles.olderNote, { color: theme.muted }]}>Older stories will appear here.</Text>
      ) : null}
      <View style={styles.controls}>
        <View style={[styles.field, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <Icon ios="magnifyingglass" android="search" color={theme.muted} size={18} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search the archive"
            placeholderTextColor={theme.muted}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            style={[styles.input, { color: theme.text }]}
            accessibilityLabel="Search the archive"
          />
          {query.length > 0 ? (
            <Pressable accessibilityLabel="Clear search" onPress={() => setQuery('')} hitSlop={8}>
              <Text style={[styles.clear, { color: theme.muted }]}>Clear</Text>
            </Pressable>
          ) : null}
        </View>
        <Text style={[styles.filterLabel, { color: theme.muted }]}>Type</Text>
        <View style={styles.timeChips}>
          {FILTERS.map((option) => {
            const selected = option === filter;
            return (
              <Pressable
                key={option}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => setFilter(option)}
                style={[styles.chip, { backgroundColor: selected ? theme.chipActive : theme.chip }]}>
                <Text style={{ color: selected ? theme.chipActiveText : theme.chipText, fontWeight: '700' }}>
                  {filterLabel(option)}
                </Text>
              </Pressable>
            );
          })}
        </View>
        <Text style={[styles.filterLabel, { color: theme.muted }]}>Source</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: source == null }}
            onPress={() => setSource(null)}
            style={[styles.chip, { backgroundColor: source == null ? theme.chipActive : theme.chip }]}>
            <Text style={{ color: source == null ? theme.chipActiveText : theme.chipText, fontWeight: '700' }}>
              All shows
            </Text>
          </Pressable>
          {sources.map((name) => {
            const selected = name === source;
            return (
              <Pressable
                key={name}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => setSource(selected ? null : name)}
                style={[styles.chip, { backgroundColor: selected ? theme.chipActive : theme.chip }]}>
                <Text style={{ color: selected ? theme.chipActiveText : theme.chipText, fontWeight: '700' }}>{name}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
        <Text style={[styles.filterLabel, { color: theme.muted }]}>Date</Text>
        <View style={styles.timeChips}>
          {TIMEFRAMES.map((option) => {
            const selected = option.id === timeframe;
            return (
              <Pressable
                key={option.id}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => chooseTimeframe(option.id)}
                style={[styles.chip, { backgroundColor: selected ? theme.chipActive : theme.chip }]}>
                <Text style={{ color: selected ? theme.chipActiveText : theme.chipText, fontWeight: '700' }}>
                  {option.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
        {timeframe === 'custom' ? (
          <View style={styles.dates}>
            <DateField label="From" value={fromDate} onChange={setFromDate} />
            <DateField label="To" value={toDate} onChange={setToDate} />
          </View>
        ) : null}
      </View>
      {loading ? (
        <View style={styles.fill}>
          <View style={styles.centered}>
            <ActivityIndicator color={theme.header} />
            <Text style={[styles.body, { color: theme.muted }]}>Loading the archive…</Text>
          </View>
          <ScreenDisclaimer />
        </View>
      ) : (
        <FlatList
          style={styles.fill}
          data={results}
          keyExtractor={(item) => item.id}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void onRefresh()}
              tintColor={theme.gold}
              colors={[theme.header]}
            />
          }
          contentContainerStyle={results.length === 0 ? styles.emptyList : styles.list}
          ListFooterComponent={<ScreenDisclaimer />}
          ListHeaderComponent={
            browsing && !error ? (
              <Text style={[styles.count, { color: theme.muted }]}>
                {results.length === 1 ? '1 item' : `${results.length} items`}
                {source ? ` from ${source}` : ''}
                {query.trim() ? ` for “${query.trim()}”` : ''}
              </Text>
            ) : undefined
          }
          ListEmptyComponent={
            !browsing && !error ? undefined : (
              <View style={styles.centered}>
                <Text style={[styles.emptyTitle, { color: theme.text }]}>
                  {error ? 'Search is unavailable' : 'Nothing matches'}
                </Text>
                <Text style={[styles.body, { color: theme.muted }]}>
                  {error
                    ? error
                    : 'Nothing matches that source, type, time range, and search. Try All shows, Any time, or a different word.'}
                </Text>
              </View>
            )
          }
          renderItem={({ item }) => <NewsCard item={item} />}
        />
      )}
      <BottomAdSlot />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  fill: { flex: 1 },
  olderNote: {
    fontSize: 13,
    lineHeight: 18,
    textAlign: 'center',
    paddingHorizontal: 20,
    paddingTop: 12,
  },
  controls: { paddingTop: 12, gap: 10 },
  field: {
    marginHorizontal: 16,
    minHeight: 48,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  input: { flex: 1, fontSize: 16, paddingVertical: 10 },
  clear: { fontWeight: '700', fontSize: 14 },
  chips: { paddingHorizontal: 16, gap: 8, paddingBottom: 4 },
  filterLabel: {
    marginHorizontal: 20,
    marginTop: 2,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 1.1,
    textTransform: 'uppercase',
  },
  timeChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 16,
    gap: 8,
  },
  dates: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 16,
    gap: 12,
  },
  chip: {
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  list: { paddingTop: 8, paddingBottom: 8, flexGrow: 1 },
  emptyList: { flexGrow: 1, paddingBottom: 8 },
  count: { marginHorizontal: 20, marginBottom: 10, fontSize: 13, fontWeight: '700' },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 28,
    gap: 8,
  },
  emptyTitle: { fontFamily: serifFamily, fontSize: 26, textAlign: 'center' },
  body: { fontSize: 15, lineHeight: 22, textAlign: 'center' },
});
