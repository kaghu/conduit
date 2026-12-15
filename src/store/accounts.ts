import { create } from "zustand";
import { conduit } from "@/lib/conduit";
import type { AccountView, AuthMethod, TerminalEvent } from "@/lib/types";
import { useLayout } from "@/store/layout";
import { useTerminals } from "@/store/terminals";

interface AccountsState {
  accounts: AccountView[];
  load: () => Promise<void>;
  create: (alias: string, color: string, authMethod: AuthMethod) => Promise<AccountView>;
  remove: (id: string) => Promise<void>;
  upsert: (a: AccountView) => void;
}

export const useAccounts = create<AccountsState>((set) => ({
  accounts: [],
  load: async () => {
    set({ accounts: await conduit.accounts.list() });
  },
  create: async (alias, color, authMethod) => {
    const a = await conduit.accounts.create(alias, color, authMethod);
    set((s) => ({ accounts: [...s.accounts.filter((x) => x.id !== a.id), a] }));
    return a;
  },
  remove: async (id) => {
    await conduit.accounts.remove(id);
    set((s) => ({ accounts: s.accounts.filter((a) => a.id !== id) }));
  },
  upsert: (a) =>
    set((s) =>
      s.accounts.some((x) => x.id === a.id)
        ? { accounts: s.accounts.map((x) => (x.id === a.id ? a : x)) }
        : { accounts: [...s.accounts, a] },
    ),
}));

/**
 * The account shown in the user menu: the saved one if it still exists, else the
 * first logged-in account, else the first account, else none.
 */
export function resolveCurrentAccount(
  accounts: AccountView[],
  id: string | null,
): AccountView | null {
  return (
    accounts.find((a) => a.id === id) ??
    accounts.find((a) => a.authenticated) ??
    accounts[0] ??
    null
  );
}

export function useCurrentAccount(): AccountView | null {
  const accounts = useAccounts((s) => s.accounts);
  const id = useLayout((s) => s.ui.currentAccountId);
  return resolveCurrentAccount(accounts, id);
}

/** Login tab id per account id, so the tab can be marked on success. */
const loginTabs = new Map<string, string>();

/** True while this account's login tab is still open (a closed tab frees the account for a new login). */
export function hasOpenLoginTab(accountId: string): boolean {
  const tabId = loginTabs.get(accountId);
  return !!tabId && useTerminals.getState().tabs.some((t) => t.id === tabId);
}

/**
 * Starts the CLI login before any tab exists, so a failure (for example
 * "Claude CLI not found") leaves no tab. The full event log is kept and
 * replayed to every listener that attaches (the view may mount more than once). Rejects on failure.
 */
export async function startLogin(account: AccountView): Promise<void> {
  const log: TerminalEvent[] = [];
  let live: ((e: TerminalEvent) => void) | null = null;
  const onEvent = (e: TerminalEvent) => {
    log.push(e);
    live?.(e);
  };

  const terminalId = await conduit.accounts.login(account.id, 80, 24, onEvent);

  const open = async (
    cols: number,
    rows: number,
    liveOnEvent: (e: TerminalEvent) => void,
  ): Promise<string> => {
    live = liveOnEvent;
    for (const e of log) liveOnEvent(e);
    // The backend started at 80x24; tell it the fitted size.
    conduit.terminal.resize(terminalId, cols, rows).catch(() => {});
    return terminalId;
  };

  const tabId = useTerminals
    .getState()
    .add({ kind: "login", title: `Login: ${account.alias}`, open, external: true });
  loginTabs.set(account.id, tabId);
  useLayout.getState().openTerminal();
}

/** Boot handler for `account-authenticated`. */
export function handleAuthenticated(a: AccountView) {
  useAccounts.getState().upsert(a);
  const tabId = loginTabs.get(a.id);
  if (!tabId) return;
  loginTabs.delete(a.id);
  useTerminals.setState((s) => ({
    tabs: s.tabs.map((t) => (t.id === tabId ? { ...t, title: `${t.title} ✓` } : t)),
  }));
}
