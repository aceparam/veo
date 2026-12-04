import type { MemberListEntry } from '@app/contract';
import { Link } from 'expo-router';
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import type { ListRenderItem, NativeScrollEvent, NativeSyntheticEvent } from 'react-native';
import { FlatList, Platform, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppButton } from '../components/AppButton';
import { AppLink } from '../components/AppLink';
import { AppText } from '../components/AppText';
import { useAnnounce } from '../components/ScreenAnnouncer';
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
 * The `members` layout keeps it, and what it holds, while a profile opened
 * from it is shown, hiding it meanwhile; so going back to it neither loads
 * it again nor loses the place the person had scrolled to. A profile opened
 * at its own address, from a shared link, does not load the list: it is
 * loaded only when it is first shown.
 */
export function MembersListScreen({ hidden = false }: { readonly hidden?: boolean }) {
  const { state, load } = useMembers();
  const list = useRef<FlatList<MemberListEntry>>(null);
  const offset = useRef(0);
  const title = t('member.members.title');
  const announce = useAnnounce();

  // Loaded when the list is first shown, not while it waits hidden behind a
  // profile opened from a shared link (task 2.8 of add-member-profiles);
  // once loaded, it is kept for going back.
  useEffect(() => {
    if (state.status === 'idle' && !hidden) load();
  }, [state.status, load, hidden]);

  const announcement =
    state.status === 'loaded'
      ? title
      : state.status === 'failed'
        ? state.problem
        : t('member.members.loading');
  // Said when the list appears, and again when it is shown after a profile.
  useEffect(() => {
    if (!hidden) announce(announcement);
  }, [announce, announcement, hidden]);

  const shown = useRef(!hidden);
  shown.current = !hidden;
  const remember = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    // Hiding the list can move it to its top; that is not the person scrolling.
    if (shown.current) offset.current = event.nativeEvent.contentOffset.y;
  }, []);
  // Back from a profile on Android and iOS: the list stayed as it was, drawn
  // and measured, while it was hidden; it is put back at the place the person
  // left it. On the web it stays laid out while hidden, and the browser keeps
  // its place itself, moving it when entries above the place are drawn with
  // heights other than the list had estimated; putting back the number saved
  // before would undo that and show entries above the place left.
  useEffect(() => {
    if (Platform.OS === 'web' || hidden || offset.current === 0) return;
    list.current?.scrollToOffset({ offset: offset.current, animated: false });
  }, [hidden]);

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
    <SafeAreaView
      style={[styles.safeArea, hidden && styles.hidden]}
      testID={hidden ? undefined : 'members-screen'}
    >
      <View role="main" style={styles.main}>
        <ScreenLayoutContext.Provider value="form">
          <FlatList
            ref={list}
            data={members}
            renderItem={renderEntry}
            keyExtractor={keyOf}
            ListHeaderComponent={header}
            contentContainerStyle={styles.content}
            onScroll={remember}
            scrollEventThrottle={16}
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
  // Out of sight and out of reach of the keyboard and screen readers. On the
  // web the list stays laid out, invisible, behind the profile: hidden with
  // `display: none` it has no layout, so its scrolling area reads as scrolled
  // to the top, and a scroll event then (some browsers send one) moves the
  // list's drawn window to the top. Shown again at the place it was left,
  // it would draw nothing there until it had drawn every entry from the top.
  hidden: Platform.select({
    web: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      visibility: 'hidden',
      pointerEvents: 'none',
    },
    default: { display: 'none' },
  }),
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
