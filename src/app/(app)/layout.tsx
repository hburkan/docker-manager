import { RefreshProvider } from "@/components/refresh-provider";
import { AppShell } from "@/components/layout/app-shell";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <RefreshProvider>
      <AppShell>{children}</AppShell>
    </RefreshProvider>
  );
}