import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CopyButton } from "./copy-button";
import { cn } from "@/lib/utils";

export interface KeyValueRow {
  key: string;
  value: React.ReactNode;
  mono?: boolean;
  copyable?: boolean;
  truncate?: boolean;
}

interface KeyValueTableProps {
  rows: KeyValueRow[];
  empty?: React.ReactNode;
}

export function KeyValueTable({ rows, empty }: KeyValueTableProps) {
  if (rows.length === 0 && empty) return <>{empty}</>;

  return (
    <div className="overflow-hidden rounded-lg border">
      <Table>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="h-9 w-[40%]">Key</TableHead>
            <TableHead className="h-9">Value</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.key} className="align-middle">
              <TableCell className="py-2 align-top font-mono text-xs text-muted-foreground">
                {row.key}
              </TableCell>
              <TableCell className="py-2">
                <span
                  className={cn(
                    "flex items-center gap-1.5 text-xs",
                    row.mono && "font-mono",
                    row.truncate && "truncate"
                  )}
                >
                  <span className={cn(row.truncate && "min-w-0 truncate")}>{row.value}</span>
                  {row.copyable && (
                    <CopyButton text={typeof row.value === "string" ? row.value : ""} className="shrink-0" />
                  )}
                </span>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}