import { DataTable } from "@/components/data-table";
import { SectionHeading } from "@/components/section-heading";
import { listAuditTrailViews } from "@/lib/services/live-data";
import { Pagination } from "@/components/ui/pagination";
import { parsePage } from "@/lib/pagination";
import { humanizeStatus, roleLabel } from "@/lib/utils";

export default async function RegistrarAuditLogsPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const page = parsePage((await searchParams).page);
  const auditTrail = await listAuditTrailViews({ page });

  return (
    <div>
      <SectionHeading
        title="Logs"
        description="Important registrar actions are recorded locally and mirrored to blockchain audit proofs when configured."
      />
      <DataTable title="Audit log" rows={auditTrail.rows}
        emptyMessage="No audit records found yet."
        columns={[
          { key: "createdAt", label: "Date and time", render: (row) => row.createdAt },
          { key: "reference", label: "Reference", render: (row) => row.referenceId },
          { key: "action", label: "Action", render: (row) => row.action },
          { key: "role", label: "Role", render: (row) => roleLabel(row.actorRole) },
          { key: "hash", label: "Record hash", render: (row) => <span className="font-mono text-xs">{row.hash}</span> },
          { key: "status", label: "Status", render: (row) => humanizeStatus(row.status) },
          { key: "tx", label: "Transaction", render: (row) => <span className="font-mono text-xs">{row.transactionHash}</span> },
        ]}
      />
      <Pagination page={auditTrail.page} totalPages={Math.ceil(auditTrail.total / auditTrail.pageSize)} basePath="/registrar/audit-logs" total={auditTrail.total} pageSize={auditTrail.pageSize} />
    </div>
  );
}
