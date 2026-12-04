"use client";

import { FilePlus } from "lucide-react";
import { type FormEvent, useRef, useState } from "react";
import { actionToast as toast } from "@/lib/action-toast";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Input, Label, Required, Select, Textarea } from "@/components/ui/input";
import { DOCUMENT_REQUEST_REASONS, GRADE_LEVELS, SHS_STRANDS } from "@/lib/constants";
import { buildRequestReviewRows } from "@/lib/request-review";

/** Sentinel choice appended after the predefined request reasons. */
const OTHER_REASON = "Other";

export function RequestForm({ documentTypes }: { documentTypes: Array<{ id: string; name: string }> }) {
  const [loading, setLoading] = useState(false);
  const [trackingNumber, setTrackingNumber] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [gradeLevel, setGradeLevel] = useState("");
  const [requestReason, setRequestReason] = useState("");
  const [reviewRows, setReviewRows] = useState<ReturnType<typeof buildRequestReviewRows>>([]);
  const pendingFormRef = useRef<FormData | null>(null);

  const needsStrand = gradeLevel === "11" || gradeLevel === "12";

  function handleFormSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const reason = String(formData.get("requestReason") ?? "");
    const purpose =
      reason === OTHER_REASON ? String(formData.get("purposeDetails") ?? "").trim() : reason;
    // Ten spaces pass the field's required/minLength checks; the schema trims
    // and rejects them too, but this guard explains it up front instead of a
    // server-side rejection.
    if (purpose.length < 10) {
      toast.error("Please describe your reason for requesting (at least 10 characters).");
      return;
    }
    pendingFormRef.current = formData;
    setReviewRows(buildRequestReviewRows({
      documentType: String(formData.get("documentType") ?? ""),
      reason,
      purpose,
      gradeLevel: String(formData.get("gradeLevelNeeded") ?? ""),
      strandNeeded: needsStrand ? String(formData.get("strandNeeded") ?? "") : "",
      sectionNeeded: String(formData.get("sectionNeeded") ?? ""),
      remarks: String(formData.get("remarks") ?? ""),
    }));
    setConfirmOpen(true);
  }

  async function submitRequest() {
    const formData = pendingFormRef.current;
    if (!formData) {
      return;
    }

    setLoading(true);
    setTrackingNumber(null);

    // The reason dropdown is the request purpose; "Other" swaps in the
    // free-text field's value instead.
    const reason = String(formData.get("requestReason") ?? "");
    const purpose =
      reason === OTHER_REASON ? String(formData.get("purposeDetails") ?? "").trim() : reason;

    try {
      const response = await fetch("/api/document-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          documentType: formData.get("documentType"),
          purpose,
          gradeLevelNeeded: formData.get("gradeLevelNeeded"),
          strandNeeded: needsStrand ? formData.get("strandNeeded") : "",
          sectionNeeded: formData.get("sectionNeeded"),
          remarks: formData.get("remarks"),
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        toast.error(data.error ?? "Unable to submit request.");
        return;
      }

      setTrackingNumber(data.trackingNumber);
      toast.success("Document request submitted.");
      setConfirmOpen(false);
    } catch {
      toast.error("Unable to submit request. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Document request form</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleFormSubmit} className="grid gap-5">
            <div className="grid gap-2">
              <Label htmlFor="documentType">Document type <Required /></Label>
              <Select id="documentType" name="documentType" required defaultValue="">
                <option value="" disabled>
                  Select document type
                </option>
                {documentTypes.map((type) => (
                  <option key={type.id} value={type.name}>
                    {type.name}
                  </option>
                ))}
              </Select>
              {documentTypes.length === 0 ? (
                <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                  No document types are available for requests right now. Please contact the registrar.
                </p>
              ) : null}
            </div>
            <div className="grid gap-2">
              <Label htmlFor="requestReason">Reason for requesting <Required /></Label>
              <Select
                id="requestReason"
                name="requestReason"
                required
                value={requestReason}
                onChange={(event) => setRequestReason(event.target.value)}
              >
                <option value="" disabled>
                  Select reason for requesting
                </option>
                {[...DOCUMENT_REQUEST_REASONS, OTHER_REASON].map((reason) => (
                  <option key={reason} value={reason}>
                    {reason}
                  </option>
                ))}
              </Select>
              {requestReason === OTHER_REASON ? (
                <Textarea
                  id="purposeDetails"
                  name="purposeDetails"
                  required
                  minLength={10}
                  maxLength={2000}
                  placeholder="Describe your reason for requesting this document…"
                />
              ) : null}
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <div className="grid gap-2">
                <Label htmlFor="gradeLevelNeeded">Grade level <Required /></Label>
                <Select
                  id="gradeLevelNeeded"
                  name="gradeLevelNeeded"
                  required
                  value={gradeLevel}
                  onChange={(event) => setGradeLevel(event.target.value)}
                >
                  <option value="" disabled>
                    Select grade level
                  </option>
                  {GRADE_LEVELS.map((grade) => (
                    <option key={grade} value={grade}>
                      Grade {grade}
                    </option>
                  ))}
                </Select>
              </div>
              {needsStrand ? (
                <div className="grid gap-2">
                  <Label htmlFor="strandNeeded">Strand <Required /></Label>
                  <Select id="strandNeeded" name="strandNeeded" required defaultValue="">
                    <option value="" disabled>
                      Select strand
                    </option>
                    {SHS_STRANDS.map((strand) => (
                      <option key={strand} value={strand}>
                        {strand}
                      </option>
                    ))}
                  </Select>
                </div>
              ) : null}
              <div className="grid gap-2">
                <Label htmlFor="sectionNeeded">Section <span className="font-normal text-slate-500">(optional)</span></Label>
                <Input id="sectionNeeded" name="sectionNeeded" maxLength={40} placeholder="e.g. Mabini" />
              </div>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="remarks">Additional remarks</Label>
              <Textarea id="remarks" name="remarks" maxLength={2000} placeholder="Optional details for the registrar" />
            </div>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <Button type="submit" tone="success" loading={loading}>
                {loading ? null : <FilePlus className="h-4 w-4" aria-hidden />}
                {loading ? "Submitting…" : "Submit request"}
              </Button>
              {trackingNumber ? (
                <span className="rounded-md bg-rose-50 px-3 py-2 text-sm font-medium text-brand ring-1 ring-rose-100">
                  Tracking number: {trackingNumber}
                </span>
              ) : null}
            </div>
          </form>
        </CardContent>
      </Card>
      <ConfirmDialog
        open={confirmOpen}
        title="Submit this document request?"
        message="Please check that these details are correct before submitting."
        confirmLabel="Submit request"
        loading={loading}
        onConfirm={submitRequest}
        onCancel={() => setConfirmOpen(false)}
      >
        <dl className="grid gap-0.5 rounded-xl border border-border bg-slate-50 px-4 py-2">
          {reviewRows.map((row) => (
            <div key={row.label} className="grid gap-1 border-b border-slate-200/80 py-2.5 last:border-0 sm:grid-cols-[minmax(9rem,0.38fr)_1fr] sm:gap-4">
              <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{row.label}</dt>
              <dd className="break-words text-sm font-medium leading-5 text-slate-900">{row.value}</dd>
            </div>
          ))}
        </dl>
      </ConfirmDialog>
    </>
  );
}
