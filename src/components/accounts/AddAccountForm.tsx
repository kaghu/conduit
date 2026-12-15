import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import type { AuthMethod } from "@/lib/types";
import { startLogin, useAccounts } from "@/store/accounts";

export const PRESET_COLORS = ["#3b82f6", "#22c55e", "#f59e0b", "#ef4444", "#a855f7", "#14b8a6"];

export function AddAccountForm({ onLoginStarted }: { onLoginStarted?: () => void }) {
  const create = useAccounts((s) => s.create);
  const [alias, setAlias] = useState("");
  const [color, setColor] = useState(PRESET_COLORS[0]);
  const [authMethod, setAuthMethod] = useState<AuthMethod>("email");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = alias.trim();
    if (!trimmed) {
      setError("Alias is required");
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const account = await create(trimmed, color, authMethod);
      setAlias("");
      await startLogin(account);
      onLoginStarted?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3" noValidate>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="account-alias">Alias</Label>
        <Input id="account-alias" value={alias} onChange={(e) => setAlias(e.target.value)} />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label>Color</Label>
        <div className="flex gap-2">
          {PRESET_COLORS.map((hex) => (
            <button
              key={hex}
              type="button"
              aria-label={`Color ${hex}`}
              aria-pressed={color === hex}
              onClick={() => setColor(hex)}
              className={cn(
                "size-6 rounded-full border-2 border-transparent",
                color === hex && "border-text-primary",
              )}
              style={{ backgroundColor: hex }}
            />
          ))}
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label>Sign-in method</Label>
        <div className="flex gap-2">
          {(["email", "google"] as const).map((m) => (
            <Button
              key={m}
              type="button"
              size="sm"
              variant={authMethod === m ? "secondary" : "outline"}
              aria-pressed={authMethod === m}
              onClick={() => setAuthMethod(m)}
            >
              {m === "email" ? "Email" : "Google"}
            </Button>
          ))}
        </div>
      </div>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <Button type="submit" size="sm" disabled={busy}>
        Add account
      </Button>
    </form>
  );
}
