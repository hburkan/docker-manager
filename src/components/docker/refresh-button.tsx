"use client";

import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useRefresh } from "@/components/refresh-provider";
import { cn } from "@/lib/utils";
import { useState } from "react";

export function RefreshButton({ className }: { className?: string }) {
  const { refresh } = useRefresh();
  const [spinning, setSpinning] = useState(false);

  const handleClick = async () => {
    setSpinning(true);
    await refresh();
    setTimeout(() => setSpinning(false), 600);
  };

  return (
    <Button variant="outline" size="sm" onClick={handleClick} className={className}>
      <RefreshCw className={cn("size-3.5", spinning && "animate-spin")} />
      Refresh
    </Button>
  );
}