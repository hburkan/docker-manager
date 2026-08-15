import { cn } from "@/lib/utils";

interface UsageBarProps {
  label: string;
  value: number;
  max?: number;
  display: string;
  tone?: "default" | "warning" | "error";
}

function toneClass(tone: NonNullable<UsageBarProps["tone"]>): string {
  switch (tone) {
    case "warning":
      return "bg-warning";
    case "error":
      return "bg-error";
    default:
      return "bg-primary";
  }
}

export function UsageBar({ label, value, max = 100, display, tone = "default" }: UsageBarProps) {
  const clamped = Math.max(0, Math.min(100, max > 0 ? (value / max) * 100 : 0));
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-xs">
        <span className="font-medium text-muted-foreground">{label}</span>
        <span className="font-mono">{display}</span>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
        <div
          className={cn("h-full rounded-full transition-all duration-500", toneClass(tone))}
          style={{ width: `${clamped}%` }}
        />
      </div>
    </div>
  );
}