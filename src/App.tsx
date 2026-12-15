import { useState } from "react";
import { AccountsDialog } from "@/components/accounts/AccountsDialog";
import { AppShell } from "@/components/shell/AppShell";

export default function App() {
  const [accountsOpen, setAccountsOpen] = useState(false);
  return (
    <>
      <AppShell onAccountsClick={() => setAccountsOpen(true)} />
      <AccountsDialog open={accountsOpen} onOpenChange={setAccountsOpen} />
    </>
  );
}
