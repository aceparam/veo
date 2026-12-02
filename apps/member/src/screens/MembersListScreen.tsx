import type { MemberListEntry } from '@app/contract';
import { Link } from 'expo-router';
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import type { ListRenderItem, ViewToken } from 'react-native';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppButton } from '../components/AppButton';
import { AppLink } from '../components/AppLink';
import { AppText } from '../components/AppText';
import { useScreenAnnouncement } from '../components/ScreenAnnouncer';
import { ScreenLayoutContext } from '../components/ScreenLayout';
import { t } from '../i18n';
import { useMembers } from '../profiles/MembersContext';
import {
  colors,
  focusOutline,
  maximumContentWidth,
  minimumTouchTarget,
  spacing,
} from '../theme/tokens';

/**
 * One entry: the member's name, as a link to the whole profile, then their
 * former employer and the year they left when given, and that it is written
 * by the member and not checked. Each field is its own piece of text, shown
 * exactly as saved: never joined into one string, never made into a link.
 */
const MemberEntry = memo(function MemberEntry({ member }: { readonly member: MemberListEntry }) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={styles.column}>
      <Link href={{ pathname: '/members/[id]', params: { id: member.id } }} asChild>
        <Pressable
          accessibilityRole="link"
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          style={StyleSheet.flatten([styles.entry, focused && focusOutline])}
          testID="member-entry"
        >
          <AppText variant="label" color="primary" underline>
            {member.displayName}
          </AppText>
          {member.formerEmployer === undefined ? null : <AppText>{member.formerEmployer}</AppText>}
          {member.yearLeft === undefined ? null : (
            <AppText>{t('member.members.entry.yearLeft', { year: member.yearLeft })}</AppText>
          )}
          <AppText>{t('member.members.entry.notChecked')}</AppText>
        </Pressable>
      </Link>
    </View>
  );
});

const renderEntry: ListRenderItem<MemberListEntry> = ({ item }) => <MemberEntry member={item} />;
const keyOf = (member: MemberListEntry) => member.id;

/**
 * The members list (spec `member-profiles`, "Seeing other members"): every
 * member with a profile that is shown, by display name, as the service
 * ordered it.
 *
 * The list is virtualized, so a few hundred entries cost no more to show
 * than a screenful. That is why this screen has its own frame instead of
 * `Screen`, whose scrolling area would render every entry at once: a
 * `FlatList` is the scrolling area here. The frame keeps everything else
 * `Screen` gives: clear of notches, a readable column, the main landmark,
 * text that grows, and the screen announced when it appears.
 *
 * What the list holds comes from the `members` layout, which keeps it in
 * memory, so going back to it does not load it again; the place the person
 * had scrolled to is kept there too.
 */
export function MembersListScreen() {
  const { state, load, firstShown } = useMembers();
  const list = useRef<FlatList<MemberListEntry>>(null);
  const restored = useRef(firstShown.current === 0);
  const attempts = useRef(0);
  const title = t('member.members.title');

  useEffect(() => {
    if (state.status === 'idle') load();
  }, [state.status, load]);

  const announcement =
    state.status === 'loaded'
      ? title
      : state.status === 'failed'
        ? state.problem
        : t('member.members.loading');
  useScreenAnnouncement(announcement);

  // Which entry is at the top of the display, remembered as the person
  // scrolls. The list asks for this callback once, so it never changes.
  const remember = useRef(({ viewableItems }: { viewableItems: ViewToken[] }) => {
    const top = viewableItems[0]?.index;
    if (typeof top !== 'number') return;
    // Put back: from now on, what the person does is remembered.
    if (!restored.current && top === firstShown.current) restored.current = true;
    console.log('DBG viewable', top, restored.current, firstShown.current);
    else if (restored.current) firstShown.current = top;
  }).current;
  // Back from a profile: the entry that was at the top is put there again.
  // Entries further down are drawn only once the list gets near them, so
  // until it is drawn the list moves to the last one it has, which draws
  // more, and tries again.
  const scrollBack = useCallback(() => {
    if (restored.current) return;
    attempts.current += 1;
    console.log('DBG scrollBack', attempts.current, firstShown.current);
    if (attempts.current > 100) restored.current = true;
    list.current?.scrollToIndex({ index: firstShown.current, viewPosition: 0, animated: false });
  }, [firstShown]);
  const scrollBackFailed = useCallback(
    ({ highestMeasuredFrameIndex }: { highestMeasuredFrameIndex: number }) => {
      console.log('DBG failed', highestMeasuredFrameIndex);
      list.current?.scrollToIndex({ index: highestMeasuredFrameIndex, animated: false });
      setTimeout(scrollBack, 16);
    },
    [scrollBack],
  );
  const restore = useCallback(() => {
    if (restored.current) return;
    scrollBack();
  }, [scrollBack]);
  useEffect(() => {
    // Should the place never be reached exactly, stop trying after a moment.
    if (restored.current || state.status !== 'loaded') return undefined;
    const done = setTimeout(() => {
      restored.current = true;
    }, 1500);
    return () => clearTimeout(done);
  }, [state.status]);

  const members = state.status === 'loaded' ? state.members : [];
  const header = (
    <View style={[styles.column, styles.header]}>
      <AppText variant="title">{title}</AppText>
      <AppText>{t('member.members.notChecked')}</AppText>
      {state.status === 'loaded' && members.length > 0 ? (
        <AppText testID="members-count">
          {members.length === 1
            ? t('member.members.count.one')
            : t('member.members.count.many', { count: members.length })}
        </AppText>
      ) : null}
      {state.status === 'loading' || state.status === 'idle' ? (
        <AppText>{t('member.members.loading')}</AppText>
      ) : null}
      {state.status === 'failed' ? (
        <>
          <AppText color="error" testID="members-problem">
            {state.problem}
          </AppText>
          <AppButton label={t('member.members.retry')} onPress={load} testID="retry-button" />
        </>
      ) : null}
      {state.status === 'loaded' && members.length === 0 ? (
        <AppText testID="members-empty">{t('member.members.empty')}</AppText>
      ) : null}
      {/* Before the entries, so a keyboard reaches them without passing every member. */}
      <AppLink label={t('member.members.yourProfile')} href="/profile" testID="profile-link" />
      <AppLink label={t('member.members.home')} href="/" testID="home-link" />
    </View>
  );

  return (
    <SafeAreaView style={styles.safeArea} testID="members-screen">
      <View role="main" style={styles.main}>
        <ScreenLayoutContext.Provider value="form">
          <FlatList
            ref={list}
            data={members}
            renderItem={renderEntry}
            keyExtractor={keyOf}
            ListHeaderComponent={header}
            contentContainerStyle={styles.content}
            onViewableItemsChanged={remember}
            onContentSizeChange={restore}
            onScrollToIndexFailed={scrollBackFailed}
            initialNumToRender={12}
            maxToRenderPerBatch={12}
            windowSize={9}
            testID="screen-scroll"
          />
        </ScreenLayoutContext.Provider>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.background },
  main: { flex: 1 },
  content: { padding: spacing.large, gap: spacing.medium },
  column: {
    width: '100%',
    maxWidth: maximumContentWidth,
    alignSelf: 'center',
  },
  header: { gap: spacing.medium },
  entry: {
    minHeight: minimumTouchTarget,
    minWidth: minimumTouchTarget,
    paddingVertical: spacing.small,
    gap: spacing.small / 2,
    borderRadius: spacing.small,
  },
});
