import { Layers, Boxes } from "lucide-react";
import type { ComposeProject, Container } from "@/lib/docker/types";
import { ComposeProjectCard } from "@/components/docker/compose-project-card";
import { ContainersTable } from "@/components/containers/containers-table";
import { EmptyState } from "@/components/docker/empty-state";

interface ComposeViewProps {
  projects: ComposeProject[];
  standalone: Container[];
}

export function ComposeView({ projects, standalone }: ComposeViewProps) {
  return (
    <div className="space-y-8">
      <section className="space-y-4">
        <div className="flex items-center gap-2">
          <Layers className="size-4 text-muted-foreground" />
          <h2 className="text-sm font-semibold">
            Compose projects
            <span className="ml-1.5 font-normal text-muted-foreground">({projects.length})</span>
          </h2>
        </div>

        {projects.length === 0 ? (
          <EmptyState
            icon={Layers}
            title="No Compose projects"
            description="Containers launched with docker compose are grouped into projects here."
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {projects.map((p) => (
              <div key={p.name} id={p.name} className="scroll-mt-20">
                <ComposeProjectCard project={p} />
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="space-y-4">
        <div className="flex items-center gap-2">
          <Boxes className="size-4 text-muted-foreground" />
          <h2 className="text-sm font-semibold">
            Standalone containers
            <span className="ml-1.5 font-normal text-muted-foreground">({standalone.length})</span>
          </h2>
        </div>
        <ContainersTable
          containers={standalone}
          title=""
          description="Containers not managed by a Compose project (created directly or by other tools such as aaPanel)."
        />
      </section>
    </div>
  );
}