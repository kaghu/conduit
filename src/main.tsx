import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { conduit } from "@/lib/conduit";
import { handleAuthenticated, useAccounts } from "@/store/accounts";
import { flushSave, useLayout } from "@/store/layout";
import { revealWindow } from "@/lib/reveal";
import "./styles/globals.css";

function BootError({ message }: { message: string }) {
  return (
    <div role="alert" className="flex h-full w-full flex-col items-center justify-center gap-2 bg-surface p-8 text-center">
      <h1 className="text-lg font-medium text-danger">Conduit could not start</h1>
      <p className="max-w-xl whitespace-pre-wrap text-sm text-text-secondary">{message}</p>
    </div>
  );
}

async function boot() {
  const root = ReactDOM.createRoot(document.getElementById("root") as HTMLElement);
  try {
    const platform = await conduit.app.platform();
    document.documentElement.dataset.platform = platform;
  } catch (e) {
    console.error("platform lookup failed", e);
  }
  try {
    useLayout.getState().hydrate(await conduit.ui.get());
  } catch (e) {
    root.render(<BootError message={e instanceof Error ? e.message : String(e)} />);
    revealWindow();
    return;
  }
  useAccounts.getState().load().catch((e: unknown) => console.error("accounts load failed", e));
  conduit.accounts.onAuthenticated(handleAuthenticated).catch((e: unknown) => console.error("auth subscribe failed", e));
  root.render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
  revealWindow();
}

window.addEventListener("pagehide", flushSave);
window.addEventListener("beforeunload", flushSave);

void boot();
