import { ServerOff, TriangleAlert } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

interface ErrorStateProps {
  title?: string;
  description?: string;
  detail?: string;
  onRetry?: () => void;
}

export function DockerUnavailable({ detail, onRetry }: { detail?: string; onRetry?: () => void }) {
  return (
    <Card>
      <CardContent className="flex flex-col items-center gap-3 px-6 py-14 text-center">
        <div className="flex size-10 items-center justify-center rounded-lg bg-error/10 text-error">
          <ServerOff className="size-5" />
        </div>
        <h3 className="text-sm font-semibold">Unable to connect to Docker Engine.</h3>
        <p className="max-w-md text-sm text-muted-foreground">
          The dashboard could not reach the Docker daemon. Make sure Docker is running and the
          provider is configured correctly.
        </p>
        {detail && (
          <details className="w-full max-w-md rounded-lg border bg-muted/40 p-3 text-left">
            <summary className="cursor-pointer text-xs font-medium text-muted-foreground">
              Technical detail
            </summary>
            <pre className="mt-2 overflow-x-auto whitespace-pre-wrap break-all font-mono text-xs text-muted-foreground">
              {detail}
            </pre>
          </details>
        )}
        {onRetry && (
          <Button variant="outline" size="sm" onClick={onRetry} className="mt-1">
            Try again
          </Button>
        )}
      </CardContent>
    </Card>
  );
}

export function ErrorState({
  title = "Something went wrong",
  description,
  detail,
  onRetry,
}: ErrorStateProps) {
  return (
    <Card>
      <CardContent className="flex flex-col items-center gap-3 px-6 py-14 text-center">
        <div className="flex size-10 items-center justify-center rounded-lg bg-warning/10 text-warning">
          <TriangleAlert className="size-5" />
        </div>
        <h3 className="text-sm font-semibold">{title}</h3>
        {description && <p className="max-w-md text-sm text-muted-foreground">{description}</p>}
        {detail && (
          <details className="w-full max-w-md rounded-lg border bg-muted/40 p-3 text-left">
            <summary className="cursor-pointer text-xs font-medium text-muted-foreground">
              Technical detail
            </summary>
            <pre className="mt-2 overflow-x-auto whitespace-pre-wrap break-all font-mono text-xs text-muted-foreground">
              {detail}
            </pre>
          </details>
        )}
        {onRetry && (
          <Button variant="outline" size="sm" onClick={onRetry} className="mt-1">
            Try again
          </Button>
        )}
      </CardContent>
    </Card>
  );
}