import { DataTable } from "@/components/data-table";
import { RegistrationApproveActions } from "@/components/registration-approve-actions";
import { SectionHeading } from "@/components/section-heading";
import { listPendingRegistrations } from "@/lib/services/registrations";
import type { PendingRegistrationView } from "@/lib/types";

const columns = [
  { key: "name", label: "Applicant", render: (row: PendingRegistrationView) => row.name },
  {
    key: "studentStatus",
    label: "Status",
    render: (row: PendingRegistrationView) => (
      <span className={row.studentStatus === "Student" ? "inline-flex rounded-full bg-sky-50 px-2.5 py-1 text-xs font-medium text-sky-800" : row.studentStatus === "Alumni" ? "inline-flex rounded-full bg-violet-50 px-2.5 py-1 text-xs font-medium text-violet-800" : "inline-flex rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600"}>
        {row.studentStatus}
      </span>
    ),
  },
  { key: "schoolYear", label: "School year", render: (row: PendingRegistrationView) => row.schoolYear },
  { key: "lrn", label: "LRN", render: (row: PendingRegistrationView) => row.lrn },
  { key: "email", label: "Email", render: (row: PendingRegistrationView) => row.email },
  { key: "actions", label: "Review", render: (row: PendingRegistrationView) => <RegistrationApproveActions registration={row} /> },
];

export async function RegistrationQueue({ audience }: { audience: "Registrar" | "Admin" }) {
  const rows = await listPendingRegistrations();
  const currentStudents = rows.filter((row) => row.studentStatus === "Student").length;
  const alumni = rows.filter((row) => row.studentStatus === "Alumni").length;

  return (
    <div className="space-y-5">
      <SectionHeading
        title="Pending registrations"
        description={`${audience} staff can review applicant details and approve accounts. Approved students receive a sign-in link by email.`}
      />

      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-600">
        <p className="font-medium text-slate-900">
          {rows.length.toLocaleString("en-US")} {rows.length === 1 ? "application" : "applications"} awaiting review
        </p>
        <span className="hidden h-4 border-l border-slate-200 sm:block" aria-hidden="true" />
        <p>{currentStudents.toLocaleString("en-US")} current {currentStudents === 1 ? "student" : "students"}</p>
        <p>{alumni.toLocaleString("en-US")} alumni</p>
      </div>

      <DataTable
        title="Registration queue"
        columns={columns}
        rows={rows}
        emptyMessage="No registrations are waiting for review."
        rowClassName={() => "hover:bg-rose-50/40"}
      />
    </div>
  );
}
