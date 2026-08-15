import { PageHeader } from "./page-header";
import { DockerUnavailable, ErrorState } from "./error-state";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

export interface PageError {
  code: string;
  message: string;
}

export function errorFrom(e: unknown): PageError {
  return {
    code: e instanceof Error && "code" in e ? String((e as { code: string }).code) : "INTERNAL_ERROR",
    message: e instanceof Error ? e.message : "An unexpected error occurred.",
  };
}

export function PageWithError({
  title,
  description,
  error,
}: {
  title: string;
  description: string;
  error: PageError | null;
}) {
  return (
    <div className="space-y-6">
      <PageHeader title={title} description={description} />
      {error?.code === "DOCKER_UNAVAILABLE" ? (
        <DockerUnavailable detail={error?.message} />
      ) : (
        <ErrorState detail={error?.message} />
      )}
    </div>
  );
}

export function TablePageSkeleton({ description }: { description?: string }) {
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <Skeleton className="h-6 w-40" />
        {description && <Skeleton className="h-4 w-64" />}
      </div>
      <Card>
        <CardContent className="space-y-3 p-4">
          <Skeleton className="h-8 w-full" />
          {Array.from({ length: 8 }).map((_, i) => (
            <Skeleton key={i} className="h-10 w-full" />
          ))}
        </CardContent>
      </Card>
    </div>
  );
}