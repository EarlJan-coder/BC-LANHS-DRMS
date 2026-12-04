import type { ReactNode } from "react";
import { Card } from "@/components/ui/card";
import { TableSearch } from "@/components/ui/table-search";
import { cn } from "@/lib/utils";

export type TableColumn<T> = {
  key: string;
  label: string;
  render: (row: T) => ReactNode;
};

export function DataTable<T>({
  columns,
  rows,
  emptyMessage = "No records found.",
  renderRow,
  title,
  rowClassName,
}: {
  columns: TableColumn<T>[];
  rows: T[];
  emptyMessage?: string;
  renderRow?: (row: T, index: number) => ReactNode;
  title?: string;
  rowClassName?: (row: T) => string | undefined;
}) {
  return (
    <Card className="overflow-hidden" data-table-card>
      <div className="flex flex-col gap-3 border-b border-slate-100 bg-white px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
        {title ? (
          <div className="flex min-w-0 items-center">
            <div className="min-w-0">
              <h3 className="truncate text-sm font-semibold tracking-tight text-slate-950">{title}</h3>
              <p className="mt-0.5 text-xs text-slate-500">{rows.length.toLocaleString("en-US")} {rows.length === 1 ? "record" : "records"} shown</p>
            </div>
          </div>
        ) : null}
        <TableSearch label={title ? `Search ${title}` : undefined} />
      </div>
      <div
        className="overflow-x-auto focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand"
        role="region"
        aria-label={title ? `${title} table` : "Data table"}
        tabIndex={0}
      >
        <table className="min-w-full divide-y divide-slate-100 text-sm">
          <thead className="bg-slate-50/80">
            <tr>
              {columns.map((column) => (
                <th key={column.key} scope="col" className="whitespace-nowrap px-4 py-3.5 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  {column.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 bg-white">
            {rows.length === 0 ? (
              <tr data-empty-row>
                <td className="px-4 py-12 text-center text-sm text-slate-500" colSpan={columns.length}>
                  {emptyMessage}
                </td>
              </tr>
            ) : (
              rows.map((row, index) =>
                renderRow ? (
                  renderRow(row, index)
                ) : (
                    <tr key={index} className={cn("transition-colors hover:bg-slate-50/80", rowClassName?.(row))}>
                    {columns.map((column) => (
                      <td key={column.key} className="whitespace-nowrap px-4 py-3.5 text-slate-700">
                        {column.render(row)}
                      </td>
                    ))}
                  </tr>
                ),
              )
            )}
            {rows.length > 0 ? <tr data-search-empty hidden><td className="px-4 py-8 text-center text-sm text-slate-500" colSpan={columns.length}>No records match your search.</td></tr> : null}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
