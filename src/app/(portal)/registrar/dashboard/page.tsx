import { Eye, FileBadge } from "lucide-react";
import { DashboardCard } from "@/components/dashboard-card";
import { DataTable } from "@/components/data-table";
import { SectionHeading } from "@/components/section-heading";
import { StatusBadge } from "@/components/status-badge";
import { ButtonLink } from "@/components/ui/button";
import { getRegistrarDashboardData } from "@/lib/services/live-data";

export default async function RegistrarDashboardPage() {
  const { stats, requests } = await getRegistrarDashboardData();

  return (
    <div>
      <SectionHeading
        title="Registrar dashboard"
        description="Monitor request queues, document preparation, and registrar audit activity."
        actions={
          <ButtonLink href="/registrar/certificates" tone="info">
            <FileBadge className="h-4 w-4" aria-hidden />
            Certificates
          </ButtonLink>
        }
      />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {stats.map((stat) => (
          <DashboardCard key={stat.label} stat={stat} />
        ))}
      </div>
      <div className="mt-6">
        <DataTable title="Document requests" rows={requests}
          emptyMessage="No document requests have been submitted yet."
          columns={[
            { key: "tracking", label: "Tracking no.", render: (row) => row.trackingNumber },
            { key: "student", label: "Student", render: (row) => row.studentName },
            { key: "type", label: "Document", render: (row) => row.documentType },
            { key: "status", label: "Status", render: (row) => <StatusBadge status={row.status} /> },
            {
              key: "view",
              label: "View",
              render: (row) => (
                <ButtonLink href={`/registrar/requests/${row.id}`} tone="secondary" size="sm" aria-label={`View request ${row.trackingNumber}`}>
                  <Eye className="h-4 w-4" aria-hidden />
                  View
                </ButtonLink>
              ),
            },
          ]}
        />
      </div>
    </div>
  );
}
