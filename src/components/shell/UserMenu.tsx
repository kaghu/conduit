import { Check, ChevronsUpDown, Settings2, UserPlus } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAccounts, useCurrentAccount } from "@/store/accounts";
import { useLayout } from "@/store/layout";

function ColorDot({ color }: { color: string }) {
  return <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: color }} />;
}

export function UserMenu({
  onAddAccount,
  onManageAccounts,
}: {
  onAddAccount: () => void;
  onManageAccounts: () => void;
}) {
  const accounts = useAccounts((s) => s.accounts);
  const current = useCurrentAccount();
  const setCurrentAccount = useLayout((s) => s.setCurrentAccount);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label="Account menu"
        className="flex h-full min-w-0 flex-1 items-center gap-2 rounded-lg px-2 text-left outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring data-[state=open]:bg-sidebar-accent"
      >
        {current ? (
          <>
            <ColorDot color={current.color} />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-sm font-medium text-sidebar-accent-foreground">
                {current.alias}
              </span>
              <span className="truncate text-xs text-text-muted">
                {current.email ?? "Not logged in"}
              </span>
            </span>
          </>
        ) : (
          <span className="flex-1 truncate text-sm text-text-muted">No account</span>
        )}
        <ChevronsUpDown className="size-4 shrink-0 text-text-muted" />
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" className="w-56">
        {accounts.length > 0 && (
          <>
            <DropdownMenuLabel className="text-xs text-text-muted">Accounts</DropdownMenuLabel>
            {accounts.map((a) => (
              <DropdownMenuItem key={a.id} onSelect={() => setCurrentAccount(a.id)}>
                <ColorDot color={a.color} />
                <span className="flex-1 truncate">{a.alias}</span>
                {a.id === current?.id && <Check className="size-4" />}
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
          </>
        )}
        <DropdownMenuItem onSelect={onAddAccount}>
          <UserPlus className="size-4" />
          Add account…
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={onManageAccounts}>
          <Settings2 className="size-4" />
          Manage accounts…
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
