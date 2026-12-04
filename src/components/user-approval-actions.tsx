"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { actionToast as toast } from "@/lib/action-toast";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Input, Label } from "@/components/ui/input";
import { REGISTRATION_DECLINE_REASONS } from "@/lib/constants";
import type { RegistrationStatus } from "@/lib/types";

export function UserApprovalActions({
  userId,
  registrationStatus,
  studentType,
  lrn,
  name,
}: {
  userId: string;
  registrationStatus: RegistrationStatus;
  studentType: string | null;
  lrn: string;
  name: string;
}) {
  const router = useRouter();
  const [confirmingDecline, setConfirmingDecline] = useState(false);
  const [confirmingApproval, setConfirmingApproval] = useState(false);
  const [alumniLrn, setAlumniLrn] = useState("");
  const [busy, setBusy] = useState<"approved" | "declined" | null>(null);
  const [error, setError] = useState("");
  const needsAlumniLrn = studentType === "Alumni" && !lrn.trim();

  if (registrationStatus !== "pending") {
    return (
      <span className="text-sm text-slate-600">
        {registrationStatus === "approved" ? "Approved" : "Declined"}
      </span>
    );
  }

  async function decide(decision: "approved" | "declined", reason = "") {
    if (busy) return;
    setBusy(decision);
    setError("");
    try {
      const response = await fetch(`/api/registrations/${userId}/decision`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          decision,
          note: reason.trim(),
          ...(decision === "approved" && needsAlumniLrn ? { lrn: alumniLrn.trim() } : {}),
        }),
      });
      const result = await response.json();
      if (!response.ok) {
        const message = result.error ?? "Unable to review this registration.";
        setError(message);
        toast.error(message);
        return;
      }
      toast.success(
        decision === "approved" ? "The account has been approved and is active." : "The account has been declined.",
        decision === "approved" ? "Account approved" : "Account declined",
      );
      setConfirmingDecline(false);
      setConfirmingApproval(false);
      router.refresh();
    } catch {
      setError("Unable to reach the server. Check your connection and try again.");
      toast.error("Unable to review this registration.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div>
      <div className="flex items-center gap-2">
        <Button type="button" size="sm" tone="success" onClick={() => needsAlumniLrn ? setConfirmingApproval(true) : decide("approved")} loading={busy === "approved"} disabled={busy !== null}>
          Approve
        </Button>
        <Button type="button" size="sm" tone="danger" onClick={() => setConfirmingDecline(true)} disabled={busy !== null}>
          Decline
        </Button>
      </div>
      {error ? <p className="mt-1 text-xs text-red-900" role="alert">{error}</p> : null}
      <ConfirmDialog
        open={confirmingApproval}
        title="Add the alumnus’s LRN"
        message={`Enter the 12-digit Learner Reference Number for ${name} to continue with approval.`}
        confirmLabel="Save LRN and approve"
        tone="success"
        loading={busy === "approved"}
        confirmDisabled={!/^\d{12}$/.test(alumniLrn)}
        onConfirm={() => decide("approved")}
        onCancel={() => {
          if (busy !== "approved") {
            setConfirmingApproval(false);
            setAlumniLrn("");
          }
        }}
      >
        <div className="min-w-0 w-full max-w-full">
          <Label htmlFor={`account-alumni-lrn-${userId}`} className="block">Learner Reference Number (LRN)</Label>
          <Input id={`account-alumni-lrn-${userId}`} className="mt-1 block w-full min-w-0 max-w-full" value={alumniLrn} onChange={(event) => setAlumniLrn(event.target.value.replace(/\D/g, "").slice(0, 12))} inputMode="numeric" autoComplete="off" maxLength={12} placeholder="Enter 12 digits" disabled={busy === "approved"} />
          <p className="mt-1.5 max-w-full whitespace-normal text-xs text-slate-500">Use the LRN from the alumnus’s school record.</p>
        </div>
      </ConfirmDialog>
      <ConfirmDialog
        open={confirmingDecline}
        title="Decline this account?"
        message="A reason is required. It will be emailed to the account owner."
        confirmLabel="Decline"
        tone="danger"
        loading={busy === "declined"}
        reason={{
          label: "Reason for declining (required)",
          options: REGISTRATION_DECLINE_REASONS,
          placeholder: "Explain why this account is being declined…",
        }}
        onConfirm={(reason) => decide("declined", reason)}
        onCancel={() => {
          if (busy !== "declined") setConfirmingDecline(false);
        }}
      />
    </div>
  );
}
