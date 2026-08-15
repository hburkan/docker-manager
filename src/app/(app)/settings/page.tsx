import type { Metadata } from "next";
import { PageHeader } from "@/components/docker/page-header";
import { SettingsPasswordForm } from "@/components/auth/settings-password-form";
import { requirePageAuth } from "@/lib/auth/require";
import { User, ShieldCheck, Shield } from "lucide-react";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Settings",
};

export default async function SettingsPage() {
  const session = await requirePageAuth();

  return (
    <div className="space-y-6">
      <PageHeader title="Settings" description="Manage your account and access" />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-1">
          <div className="flex items-start gap-3 rounded-lg border p-4">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
              <User className="size-5" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">{session.user.email}</p>
              <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                {session.user.role === "admin" ? (
                  <Shield className="size-3.5" />
                ) : (
                  <ShieldCheck className="size-3.5" />
                )}
                <span className="capitalize">{session.user.role}</span> role
              </p>
            </div>
          </div>
        </div>
        <div className="lg:col-span-2">
          <SettingsPasswordForm />
        </div>
      </div>
    </div>
  );
}