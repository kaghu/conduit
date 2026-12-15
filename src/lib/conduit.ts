import { Channel, invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type {
  AccountView,
  AuthMethod,
  Platform,
  TerminalEvent,
  UiState,
} from "@/lib/types";

/** Tauri rejects with the command's error string; surface it as an Error. */
async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(cmd, args);
  } catch (e) {
    if (e instanceof Error) throw e;
    throw new Error(typeof e === "string" ? e : JSON.stringify(e));
  }
}

function channel(onEvent: (e: TerminalEvent) => void): Channel<TerminalEvent> {
  const ch = new Channel<TerminalEvent>();
  ch.onmessage = onEvent;
  return ch;
}

export const conduit = {
  app: {
    platform: () => call<Platform>("app_platform"),
    /** The window starts hidden (no white flash); boot shows it after the first frame. */
    showWindow: () => getCurrentWindow().show(),
  },
  ui: {
    get: () => call<UiState>("ui_get"),
    set: (ui: UiState) => call<void>("ui_set", { ui }),
  },
  accounts: {
    list: () => call<AccountView[]>("accounts_list"),
    create: (alias: string, color: string, authMethod: AuthMethod) =>
      call<AccountView>("accounts_create", { alias, color, authMethod }),
    remove: (id: string) => call<void>("accounts_remove", { id }),
    login: (
      id: string,
      cols: number,
      rows: number,
      onEvent: (e: TerminalEvent) => void,
    ) => call<string>("accounts_login", { id, cols, rows, onEvent: channel(onEvent) }),
    onAuthenticated: (cb: (a: AccountView) => void): Promise<() => void> =>
      listen<AccountView>("account-authenticated", (e) => cb(e.payload)),
  },
  terminal: {
    open: (cols: number, rows: number, onEvent: (e: TerminalEvent) => void) =>
      call<string>("terminal_open", { cols, rows, onEvent: channel(onEvent) }),
    write: (id: string, data: string) => call<void>("terminal_write", { id, data }),
    resize: (id: string, cols: number, rows: number) =>
      call<void>("terminal_resize", { id, cols, rows }),
    close: (id: string) => call<void>("terminal_close", { id }),
  },
};
