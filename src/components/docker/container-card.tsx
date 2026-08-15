import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { AppIcon } from "./app-icon";
import { StatusBadge } from "./status-badge";
import { SourceBadge } from "./source-badge";
import { PortBadge } from "./port-badge";
import type { Container } from "@/lib/docker/types";

interface ContainerCardProps {
  container: Container;
}

export function ContainerCard({ container }: ContainerCardProps) {
  return (
    <Link href={`/containers/${container.shortId}`} className="block">
      <Card className="transition-colors hover:bg-accent/40">
        <CardContent className="flex items-center gap-3 p-3">
          <AppIcon name={container.name} />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="truncate text-sm font-medium">{container.name}</span>
              <SourceBadge source={container.source} hasCompose={!!container.compose.project} />
            </div>
            <p className="mt-0.5 truncate font-mono text-xs text-muted-foreground">
              {container.repository ?? container.image}
            </p>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <StatusBadge state={container.state} health={container.health} />
              <PortBadge ports={container.ports} max={2} />
            </div>
          </div>
          <ChevronRight className={cn("size-4 shrink-0 text-muted-foreground")} />
        </CardContent>
      </Card>
    </Link>
  );
}