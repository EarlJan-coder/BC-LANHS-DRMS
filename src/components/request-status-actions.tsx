"use client";

import { Check, ClipboardCheck, PackageCheck, RotateCw, X, type LucideIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { actionToast as toast } from "@/lib/action-toast";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import type { RequestStatus } from "@/db/schema";
import { REQUEST_REJECT_REASONS } from "@/lib/constants";
import { REQUEST_ACTIONS, buildStatusUpdatePayload, disabledStatusActions, visibleStatusActions, type StatusColor } from "@/lib/request-actions";
import { cn } from "@/lib/utils";

const icons: Record<RequestStatus, LucideIcon> = {
  approved: Check,
  rejected: X,
  processing: RotateCw,
  ready_for_pickup: PackageCheck,
  claimed: ClipboardCheck,
} as Record<RequestStatus, LucideIcon>;

/** Highlight classes for the button matching the request's current status. */
const activeColors: Record<StatusColor, string> = {
  green: "bg-emerald-600 text-white shadow-sm hover:bg-emerald-700 focus-visible:outline-emerald-600",
  red: "bg-red-900 text-white shadow-sm hover:bg-red-950 focus-visible:outline-red-900",
  amber: "bg-amber-500 text-white shadow-sm hover:bg-amber-600 focus-visible:outline-amber-600",
  blue: "bg-blue-600 text-white shadow-sm hover:bg-blue-700 focus-visible:outline-blue-600",
  purple: "bg-violet-600 text-white shadow-sm hover:bg-violet-700 focus-visible:outline-violet-600",
};

export function RequestStatusActions({
  requestId,
  currentStatus,
  generatesCertificate = true,
  basePath = "/registrar",
  onStatusChange,
}: {
  requestId: string;
  currentStatus?: RequestStatus;
  generatesCertificate?: boolean;
  basePath?: "/registrar" | "/admin";
  onStatusChange?: (newStatus: RequestStatus, remarks: string) => void;
}) {
  const router = useRouter();
  const [loading, setLoading] = useState<RequestStatus | null>(null);
  const [pendingAction, setPendingAction] = useState<(typeof REQUEST_ACTIONS)[number] | null>(null);
  const [certificateProgress, setCertificateProgress] = useState(0);

  useEffect(() => {
    if (loading !== "approved") return;

    const interval = window.setInterval(() => {
      setCertificateProgress((progress) => Math.min(95, progress + Math.max(1, Math.ceil((95 - progress) * 0.08))));
    }, 900);

    return () => window.clearInterval(interval);
  }, [loading]);

  async function submitStatus(status: RequestStatus, rejectionReason?: string) {
    const payload = buildStatusUpdatePayload(status, rejectionReason, basePath === "/admin" ? "Administrator" : "Registrar");
    if (!payload) {
      toast.error("Enter a rejection reason.");
      return;
    }

    setLoading(status);
    if (status === "approved") setCertificateProgress(1);
    try {
      const response = await fetch(`/api/document-requests/${requestId}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await response.json();

      if (!response.ok) {
        toast.error(data.error ?? "Unable to update status.");
        return;
      }

      if (status === "approved" && data.certificateId) {
        setCertificateProgress(100);
        await new Promise((resolve) => window.setTimeout(resolve, 450));
        setPendingAction(null);
        // The approval auto-generated a certificate: land on it. The URL is
        // unique per certificate, so a client navigation cannot serve stale
        // content for it.
        toast.success("Approved — certificate generated.");
        router.push(`${basePath}/certificates/${data.certificateId}`);
        router.refresh();
        return;
      }

      setPendingAction(null);
      toast.success("Request status updated.");
      onStatusChange?.(status, payload.registrarRemarks);
      router.refresh();
    } catch {
      toast.error("Unable to update status. Check your connection and try again.");
    } finally {
      setLoading(null);
    }
  }

  function confirmAction(reason?: string) {
    if (!pendingAction) {
      return;
    }
    void submitStatus(pendingAction.status, pendingAction.status === "rejected" ? reason : undefined);
  }

  const disabledStatuses = disabledStatusActions(currentStatus);
  const visibleStatuses = visibleStatusActions(currentStatus);

  return (
    <>
      <div className="flex flex-wrap gap-2">
        {REQUEST_ACTIONS.filter((action) => visibleStatuses.includes(action.status)).map((action) => {
          const Icon = icons[action.status];
          const isActive = currentStatus === action.status;

          return (
            <Button
              key={action.status}
              type="button"
              tone="secondary"
              className={cn(
                activeColors[action.color],
                "border-transparent",
                isActive && "ring-2 ring-slate-900/30 ring-offset-2",
              )}
              onClick={() => setPendingAction(action)}
              loading={loading === action.status}
              disabled={loading !== null || disabledStatuses.includes(action.status)}
              aria-pressed={isActive}
            >
              {loading === action.status ? null : <Icon className="h-4 w-4" aria-hidden />}
              {loading === action.status ? "Saving…" : action.label}
            </Button>
          );
        })}
      </div>

      <ConfirmDialog
        open={pendingAction !== null}
        title={pendingAction ? `${pendingAction.label} this request?` : ""}
        message={pendingAction?.status === "approved"
          ? loading === "approved" && generatesCertificate
            ? "Certificate generation can take a while. Please keep this window open while the certificate is prepared."
            : loading === "approved"
              ? "Approving this request. Please wait…"
            : "Approve this document request? A certificate will be generated automatically after approval where applicable."
          : pendingAction?.confirm ?? ""}
        confirmLabel={pendingAction?.label}
        tone={pendingAction?.status === "rejected" ? "danger" : "success"}
        loading={loading !== null}
        reason={
          pendingAction?.status === "rejected"
            ? {
                label: "Rejection reason (required)",
                options: REQUEST_REJECT_REASONS,
                placeholder: "Explain why this request is being rejected…",
              }
            : undefined
        }
        children={loading === "approved" && generatesCertificate ? (
          <div className="rounded-lg border border-sky-100 bg-sky-50/70 p-4" role="status" aria-live="polite">
            <div className="flex items-center justify-between gap-4 text-sm">
              <span className="font-medium text-slate-800">Generating certificate…</span>
              <span className="tabular-nums font-semibold text-sky-800">{certificateProgress}%</span>
            </div>
            <div
              className="mt-3 h-2 overflow-hidden rounded-full bg-sky-100"
              role="progressbar"
              aria-label="Estimated certificate generation progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={certificateProgress}
            >
              <div className="h-full rounded-full bg-sky-600 transition-[width] duration-700 ease-out" style={{ width: `${certificateProgress}%` }} />
            </div>
            <p className="mt-2 text-xs text-slate-600">Progress is an estimate and will complete when the server finishes.</p>
          </div>
        ) : undefined}
        onConfirm={confirmAction}
        onCancel={() => setPendingAction(null)}
      />
    </>
  );
}
