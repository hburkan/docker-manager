import type { LucideIcon } from "lucide-react";
import { createElement } from "react";
import {
  Activity,
  Box,
  Container,
  Database,
  Gauge,
  Globe,
  KeyRound,
  Mail,
  Palette,
  PanelsTopLeft,
  Users,
  Workflow,
} from "lucide-react";
import { cn } from "@/lib/utils";

const APP_ICONS: [RegExp, LucideIcon][] = [
  [/vaultwarden|bitwarden|password/i, KeyRound],
  [/n8n|workflow|automation/i, Workflow],
  [/billionmail|mail|email|smtp|postfix/i, Mail],
  [/strapi|cms|blog/i, PanelsTopLeft],
  [/postgres|mysql|mariadb|mongo|redis|database|\bdb\b/i, Database],
  [/uptime[-_ ]kuma|status|health/i, Activity],
  [/beszel|monitor|grafana|prometheus/i, Gauge],
  [/turkuaz|theme|design|signature/i, Palette],
  [/crm|erp|odoo|suitecrm|customers/i, Users],
  [/web|nginx|caddy|proxy|gateway|wordpress|ghost/i, Globe],
  [/compose|project/i, Container],
];

export function appIconFor(name: string): LucideIcon {
  for (const [pattern, icon] of APP_ICONS) {
    if (pattern.test(name)) return icon;
  }
  return Box;
}

const TILE_STYLES: [RegExp, string][] = [
  [/vaultwarden|bitwarden|password/i, "bg-indigo-500/10 text-indigo-500"],
  [/n8n|workflow|automation/i, "bg-pink-500/10 text-pink-500"],
  [/billionmail|mail|email|smtp|postfix/i, "bg-blue-500/10 text-blue-500"],
  [/postgres|mysql|mariadb|mongo|redis|database|\bdb\b/i, "bg-amber-500/10 text-amber-500"],
  [/uptime[-_ ]kuma|status|health|beszel|monitor|grafana|prometheus/i, "bg-emerald-500/10 text-emerald-500"],
  [/turkuaz|theme|design|signature/i, "bg-violet-500/10 text-violet-500"],
  [/crm|erp|odoo|customers/i, "bg-cyan-500/10 text-cyan-500"],
  [/web|nginx|caddy|proxy|gateway/i, "bg-sky-500/10 text-sky-500"],
];

function tileStyleFor(name: string): string {
  for (const [pattern, style] of TILE_STYLES) {
    if (pattern.test(name)) return style;
  }
  return "bg-muted/70 text-muted-foreground";
}

interface AppIconProps {
  name: string;
  className?: string;
}

export function AppIcon({ name, className }: AppIconProps) {
  return (
    <div
      className={cn(
        "flex size-8 shrink-0 items-center justify-center rounded-lg",
        tileStyleFor(name),
        className
      )}
    >
      {createElement(appIconFor(name), { className: "size-4" })}
    </div>
  );
}