export type Platform = "win32" | "darwin";
export type AuthMethod = "email" | "google";

export interface UiState {
  leftWidth: number;
  rightWidth: number;
  terminalHeight: number;
  terminalCollapsed: boolean;
  currentAccountId: string | null;
}

/** Account (flattened) plus live auth state. */
export interface AccountView {
  id: string;
  alias: string;
  color: string;
  authMethod: AuthMethod;
  createdAt: string;
  authenticated: boolean;
  email: string | null;
}

export type TerminalEvent =
  | { kind: "data"; data: string }
  | { kind: "exit"; code: number | null };
