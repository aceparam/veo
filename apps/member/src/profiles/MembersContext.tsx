// The members list, held in memory by the `members` layout for as long as
// the person stays under `/members`, so that going back from a profile to
// the list shows it again, where they left it, without loading it again
// (spec `member-profiles`, "Back from a profile"). Nothing is kept on the
// device: leaving `/members` forgets it.
import type { MemberListEntry } from '@app/contract';
import { FEATURE_PROFILES } from '@app/contract';
import type { ReactNode, RefObject } from 'react';
import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';

import { problemMessage } from '../forms/problems';
import { useShell } from '../shell/ShellContext';

export type MembersState =
  | { readonly status: 'idle' }
  | { readonly status: 'loading' }
  | { readonly status: 'loaded'; readonly members: readonly MemberListEntry[] }
  | { readonly status: 'failed'; readonly problem: string };

interface MembersValue {
  readonly state: MembersState;
  /** Loads the list. Does nothing while a load is under way. */
  readonly load: () => void;
  /** The entry at the top of the display when the person left the list, to put them back there. */
  readonly firstShown: RefObject<number>;
}

const MembersContext = createContext<MembersValue | null>(null);

export function MembersProvider({ children }: { readonly children: ReactNode }) {
  const { api, featureSwitchedOff } = useShell();
  const [state, setState] = useState<MembersState>({ status: 'idle' });
  const loading = useRef(false);
  const firstShown = useRef(0);

  const load = useCallback(() => {
    if (loading.current) return;
    loading.current = true;
    setState({ status: 'loading' });
    void api.getMembers().then((result) => {
      loading.current = false;
      if (result.ok) {
        setState({ status: 'loaded', members: result.data.members });
        return;
      }
      // An ended session takes the person to the sign-in screen, which says so.
      if (result.error.code === 'sign_in_required') return;
      // Profiles were switched off while the app was open: every control of
      // them goes, and the layout takes the person home.
      if (result.error.code === 'not_available') {
        featureSwitchedOff(FEATURE_PROFILES);
        return;
      }
      setState({ status: 'failed', problem: problemMessage(result.error) });
    });
  }, [api, featureSwitchedOff]);

  const value = useMemo(() => ({ state, load, firstShown }), [state, load]);
  return <MembersContext.Provider value={value}>{children}</MembersContext.Provider>;
}

export function useMembers(): MembersValue {
  const value = useContext(MembersContext);
  if (!value) throw new Error('This component must be rendered inside the members layout.');
  return value;
}
