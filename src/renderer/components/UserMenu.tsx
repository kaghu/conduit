import { useEffect, useState } from 'react'
import { Check, ChevronsUpDown, LogOut, Plus, Settings } from 'lucide-react'
import { useAppStore } from '../store'
import { accountInitials } from './AccountAvatar'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'

export function UserMenu() {
  const { accounts, activeAccountId, setActiveAccount, setShowAddAccount, removeAccount, tabs } =
    useAppStore()
  const account = accounts.find((a) => a.id === activeAccountId) ?? accounts[0]
  const [email, setEmail] = useState<string | null>(null)

  useEffect(() => {
    if (!account) return
    let alive = true
    window.conduit.account.getEmail(account.id).then((e) => alive && setEmail(e))
    return () => {
      alive = false
    }
  }, [account?.id])

  if (!account) return null

  const handleRemove = async () => {
    for (const tab of tabs[account.id] ?? []) window.conduit.terminal.close(tab.id)
    await window.conduit.account.delete(account.id)
    removeAccount(account.id)
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="titlebar-no-drag flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left hover:bg-chrome-hover"
        >
          <span
            className="flex size-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white"
            // Dynamic hex: account color.
            style={{ backgroundColor: account.color }}
          >
            {accountInitials(account.alias)}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium text-text-primary">{account.alias}</span>
            <span className="block truncate text-xs text-text-muted">{email ?? 'Signed in'}</span>
          </span>
          <ChevronsUpDown className="size-4 shrink-0 text-text-muted" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" className="w-(--radix-dropdown-menu-trigger-width)">
        <DropdownMenuLabel className="text-xs text-text-muted">Accounts</DropdownMenuLabel>
        {accounts.map((a) => (
          <DropdownMenuItem key={a.id} onSelect={() => setActiveAccount(a.id)}>
            <span
              className="size-2.5 rounded-full"
              // Dynamic hex: account color.
              style={{ backgroundColor: a.color }}
            />
            <span className="flex-1 truncate">{a.alias}</span>
            {a.id === account.id && <Check className="size-4" />}
          </DropdownMenuItem>
        ))}
        <DropdownMenuItem onSelect={() => setShowAddAccount(true)}>
          <Plus className="size-4" />
          Add account
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem disabled>
          <Settings className="size-4" />
          Settings
        </DropdownMenuItem>
        <DropdownMenuItem variant="destructive" onSelect={handleRemove}>
          <LogOut className="size-4" />
          Remove {account.alias}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
