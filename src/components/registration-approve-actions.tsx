"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { actionToast as toast } from "@/lib/action-toast";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Input, Label } from "@/components/ui/input";
import { REGISTRATION_DECLINE_REASONS } from "@/lib/constants";
import type { PendingRegistrationView } from "@/lib/types";

export function RegistrationApproveActions({ registration }: { registration: PendingRegistrationView }) {
  const router = useRouter();
  const [confirmingApproval, setConfirmingApproval] = useState(false);
  const [confirmingDecline, setConfirmingDecline] = useState(false);
  const [alumniLrn, setAlumniLrn] = useState("");
  const [busy, setBusy] = useState<"approved" | "declined" | null>(null);
  const [error, setError] = useState("");
  const needsAlumniLrn = registration.studentStatus === "Alumni" && registration.lrn === "Not set";

  async function decide(decision: "approved" | "declined", reason = "") {
    if (busy) return;
    setBusy(decision);
    setError("");
    try {
      const response = await fetch(`/api/registrations/${registration.id}/decision`, {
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
        decision === "approved" ? "Registration approved and the account is active." : "Registration declined.",
        decision === "approved" ? "Account approved" : "Registration declined",
      );
      setConfirmingApproval(false);
      setConfirmingDecline(false);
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
        <Button type="button" tone="success" onClick={() => setConfirmingApproval(true)} disabled={busy !== null}>
          Approve
        </Button>
        <Button type="button" tone="danger" onClick={() => setConfirmingDecline(true)} disabled={busy !== null}>
          Decline
        </Button>
      </div>
      {error ? <p className="mt-1 text-xs text-red-900" role="alert">{error}</p> : null}
      <ConfirmDialog
        open={confirmingApproval}
        title={needsAlumniLrn ? "Add the alumnus’s LRN" : "Approve this registration?"}
        message={needsAlumniLrn
          ? `Enter the 12-digit Learner Reference Number for ${registration.name} to continue with approval.`
          : "This will activate the student account and send a sign-in link by email."}
        confirmLabel={needsAlumniLrn ? "Save LRN and approve" : "Approve registration"}
        tone="success"
        loading={busy === "approved"}
        confirmDisabled={needsAlumniLrn && !/^\d{12}$/.test(alumniLrn)}
        onConfirm={() => decide("approved")}
        {...(needsAlumniLrn ? {
          children: (
            <div className="min-w-0 w-full max-w-full">
              <Label htmlFor={`alumni-lrn-${registration.id}`} className="block">Learner Reference Number (LRN)</Label>
              <Input
                id={`alumni-lrn-${registration.id}`}
                className="mt-1 block w-full min-w-0 max-w-full"
                value={alumniLrn}
                onChange={(event) => setAlumniLrn(event.target.value.replace(/\D/g, "").slice(0, 12))}
                inputMode="numeric"
                autoComplete="off"
                maxLength={12}
                placeholder="Enter 12 digits"
                aria-describedby={`alumni-lrn-help-${registration.id}`}
                disabled={busy === "approved"}
              />
              <p id={`alumni-lrn-help-${registration.id}`} className="mt-1.5 max-w-full whitespace-normal text-xs text-slate-500">Use the LRN from the alumnus’s school record.</p>
            </div>
          ),
        } : {})}
        onCancel={() => {
          if (busy !== "approved") {
            setConfirmingApproval(false);
            setAlumniLrn("");
          }
        }}
      />
      <ConfirmDialog
        open={confirmingDecline}
        title="Decline this registration?"
        message="A reason is required. It will be emailed to the student."
        confirmLabel="Decline"
        tone="danger"
        loading={busy === "declined"}
        reason={{
          label: "Reason for declining (required)",
          options: REGISTRATION_DECLINE_REASONS,
          placeholder: "Explain why this registration is being declined…",
        }}
        onConfirm={(reason) => decide("declined", reason)}
        onCancel={() => {
          if (busy !== "declined") setConfirmingDecline(false);
        }}
      />
    </div>
  );
}
