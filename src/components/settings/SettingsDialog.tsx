import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { AccountView } from "@/lib/types";
import { hasOpenLoginTab, startLogin, useAccounts } from "@/store/accounts";
import { useTerminals } from "@/store/terminals";
import { AddAccountForm } from "@/components/accounts/AddAccountForm";

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

function status(a: AccountView) {
  if (!a.authenticated) return "Not logged in";
  return a.email ? `Logged in · ${a.email}` : "Logged in";
}

export function SettingsDialog({
  open,
  onOpenChange,
  focusAddAccount = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Opened from "Add account…": put the cursor in the alias field. */
  focusAddAccount?: boolean;
}) {
  const accounts = useAccounts((s) => s.accounts);
  const remove = useAccounts((s) => s.remove);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loggingIn, setLoggingIn] = useState<Set<string>>(new Set());
  // Subscribed so the Log in buttons update when a login tab is closed.
  useTerminals((s) => s.tabs);

  // Logins completed elsewhere since boot should show.
  useEffect(() => {
    if (open) useAccounts.getState().load().catch((e: unknown) => setError(errMsg(e)));
  }, [open]);

  async function login(a: AccountView) {
    setError(null);
    setLoggingIn((s) => new Set(s).add(a.id));
    try {
      await startLogin(a);
      // A modal dialog would block typing into the login terminal.
      onOpenChange(false);
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setLoggingIn((s) => {
        const n = new Set(s);
        n.delete(a.id);
        return n;
      });
    }
  }

  async function confirmRemove(a: AccountView) {
    setError(null);
    try {
      await remove(a.id);
      setConfirmingId(null);
    } catch (e) {
      setError(errMsg(e));
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        onOpenAutoFocus={(e) => {
          if (!focusAddAccount) return;
          e.preventDefault();
          document.getElementById("account-alias")?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>Settings</DialogTitle>
          <DialogDescription>Conduit preferences.</DialogDescription>
        </DialogHeader>
        <section aria-labelledby="settings-accounts" className="flex flex-col gap-3">
          <div>
            <h3 id="settings-accounts" className="text-sm font-medium">
              Accounts
            </h3>
            <p className="text-xs text-text-muted">Claude accounts Conduit can run as.</p>
          </div>
        <ul className="flex flex-col gap-2">
          {accounts.map((a) => (
            <li key={a.id} className="flex flex-col gap-2 rounded-md border border-chrome-border p-2">
              <div className="flex items-center gap-3">
                <span
                  aria-hidden
                  className="size-3 shrink-0 rounded-full"
                  style={{ backgroundColor: a.color }}
                />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{a.alias}</div>
                  <div className="truncate text-xs text-text-secondary">{status(a)}</div>
                </div>
                {!a.authenticated && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={loggingIn.has(a.id) || hasOpenLoginTab(a.id)}
                    onClick={() => void login(a)}
                  >
                    Log in
                  </Button>
                )}
                <Button size="sm" variant="ghost" onClick={() => setConfirmingId(a.id)}>
                  Remove
                </Button>
              </div>
              {confirmingId === a.id && (
                <div className="flex items-center gap-2 text-xs text-text-secondary">
                  <p className="flex-1">
                    {`Removes ${a.alias} from Conduit. Its Claude login folder is kept, so the Electron app still has it.`}
                  </p>
                  <Button size="sm" variant="destructive" onClick={() => void confirmRemove(a)}>
                    Confirm remove
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setConfirmingId(null)}>
                    Cancel
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
        <AddAccountForm onLoginStarted={() => onOpenChange(false)} />
        </section>
      </DialogContent>
    </Dialog>
  );
}
