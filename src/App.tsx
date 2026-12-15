import { useState } from "react";
import { SettingsDialog } from "@/components/settings/SettingsDialog";
import { AppShell } from "@/components/shell/AppShell";

export default function App() {
  const [settings, setSettings] = useState<{ open: boolean; focusAddAccount: boolean }>({
    open: false,
    focusAddAccount: false,
  });
  const openSettings = (focusAddAccount = false) => setSettings({ open: true, focusAddAccount });
  return (
    <>
      <AppShell
        onSettingsClick={() => openSettings()}
        onManageAccounts={() => openSettings()}
        onAddAccount={() => openSettings(true)}
      />
      <SettingsDialog
        open={settings.open}
        focusAddAccount={settings.focusAddAccount}
        onOpenChange={(open) => setSettings((s) => ({ ...s, open }))}
      />
    </>
  );
}
