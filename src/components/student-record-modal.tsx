"use client";

import { useEffect, useState, type FormEvent, type InputHTMLAttributes } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { actionToast as toast } from "@/lib/action-toast";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Input, Label, Required, Select, Textarea } from "@/components/ui/input";
import type { StudentView } from "@/lib/types";
import { CITY_NAMES, barangaysFor, composeAddress, parseAddress } from "@/lib/ph-address";
import { sanitizeNameInput, sanitizePhoneInput, SUFFIX_OPTIONS, suffixOptionValue } from "@/lib/form-options";
import { SCHOOL_YEAR_FORMAT_ERROR, SCHOOL_YEAR_PATTERN } from "@/lib/school-year";

const OTHER_CITY = "__other__";

const enrollmentOptions = [
  { value: "enrolled", label: "Enrolled" },
  { value: "alumni", label: "Alumni" },
  { value: "transferred", label: "Transferred" },
  { value: "inactive", label: "Inactive" },
];

type StudentDraft = {
  lrn: string;
  firstName: string;
  middleName: string;
  lastName: string;
  suffix: string;
  customSuffix: string;
  email: string;
  phone: string;
  addressCity: string;
  customAddressCity: string;
  addressBarangay: string;
  addressStreetLine: string;
  lastSchoolYearAttended: string;
  status: string;
  registrationStatus: StudentView["registrationStatus"];
  registrationNote: string;
};

function toDraft(student: StudentView): StudentDraft {
  const address = parseAddress(student.address);
  const customAddressCity = address.city && !CITY_NAMES.includes(address.city) ? address.city : "";
  return {
    lrn: student.lrn,
    firstName: sanitizeNameInput(student.firstName),
    middleName: sanitizeNameInput(student.middleName),
    lastName: sanitizeNameInput(student.lastName),
    suffix: suffixOptionValue(student.suffix),
    customSuffix: suffixOptionValue(student.suffix) === "Others" ? student.suffix.slice(0, 5) : "",
    email: student.email,
    phone: sanitizePhoneInput(student.phone),
    addressCity: customAddressCity ? OTHER_CITY : address.city,
    customAddressCity,
    addressBarangay: address.barangay,
    addressStreetLine: address.streetLine,
    lastSchoolYearAttended: student.lastSchoolYearAttended,
    status: student.status,
    registrationStatus: student.registrationStatus,
    registrationNote: "",
  };
}

export function StudentRecordModal({ student }: { student: StudentView }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(() => toDraft(student));
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const restoresAccount = student.registrationStatus === "declined" && draft.registrationStatus === "approved";

  useEffect(() => {
    if (!open) return;
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape" && !saving && !deleting) setOpen(false);
    }
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [open, saving, deleting]);

  function show() {
    setDraft(toDraft(student));
    setOpen(true);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      const response = await fetch(`/api/students/${student.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          lrn: draft.lrn,
          firstName: draft.firstName,
          middleName: draft.middleName,
          lastName: draft.lastName,
          suffix: draft.suffix === "Others" ? draft.customSuffix : draft.suffix,
          email: draft.email,
          contactNumber: draft.phone,
          address: composeAddress({
            streetLine: draft.addressStreetLine,
            barangay: draft.addressBarangay,
            city: draft.addressCity === OTHER_CITY ? draft.customAddressCity : draft.addressCity,
          }),
          lastSchoolYearAttended: draft.lastSchoolYearAttended,
          enrollmentStatus: draft.status,
          registrationStatus: draft.registrationStatus,
          registrationNote: draft.registrationNote,
        }),
      });
      const result = await response.json();
      if (!response.ok) {
        toast.error(result.error ?? "Unable to update the student record.");
        return;
      }
      toast.success(restoresAccount ? "Student record saved and account approved." : "Student record updated.");
      setOpen(false);
      router.refresh();
    } catch {
      toast.error("Unable to update the student record. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    setDeleting(true);
    try {
      const response = await fetch(`/api/students/${student.id}`, { method: "DELETE" });
      const result = await response.json();
      if (!response.ok) {
        toast.error(result.error ?? "Unable to delete the student record.");
        return;
      }
      toast.success("Account deleted.");
      setConfirmDeleteOpen(false);
      setOpen(false);
      router.refresh();
    } catch {
      toast.error("Unable to delete the student record. Check your connection and try again.");
    } finally {
      setDeleting(false);
    }
  }

  return (
    <>
      <Button type="button" tone="secondary" size="sm" onClick={show} aria-label={`Open record for ${student.name}`}>
        Edit
      </Button>

      {open ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/50 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) setOpen(false); }}>
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby={`student-record-title-${student.id}`}
            className="my-auto flex max-h-[calc(100dvh-2rem)] w-full max-w-3xl flex-col overflow-hidden whitespace-normal rounded-lg border border-border bg-white shadow-xl"
          >
            <header className="shrink-0 border-b border-border px-5 py-4">
              <h2 id={`student-record-title-${student.id}`} className="break-words text-lg font-semibold text-slate-950">Student record</h2>
              <p className="mt-1 text-sm text-slate-500">Edit the student profile and account status.</p>
            </header>

            <form onSubmit={save} className="flex min-h-0 flex-1 flex-col">
              <fieldset disabled={saving || deleting} className="grid min-h-0 flex-1 gap-4 overflow-y-auto overscroll-contain px-5 py-5 sm:grid-cols-2">
                <Field id={`student-lrn-${student.id}`} label="LRN" value={draft.lrn} maxLength={12} inputMode="numeric" pattern="[0-9]{12}" onChange={(lrn) => setDraft({ ...draft, lrn: lrn.replace(/\D/g, "").slice(0, 12) })} required />
                <Field id={`student-first-${student.id}`} label="First name" value={draft.firstName} maxLength={100} onChange={(firstName) => setDraft({ ...draft, firstName: sanitizeNameInput(firstName) })} required />
                <Field id={`student-middle-${student.id}`} label="Middle name" value={draft.middleName} maxLength={100} onChange={(middleName) => setDraft({ ...draft, middleName: sanitizeNameInput(middleName) })} />
                <Field id={`student-last-${student.id}`} label="Last name" value={draft.lastName} maxLength={100} onChange={(lastName) => setDraft({ ...draft, lastName: sanitizeNameInput(lastName) })} required />
                <div className="grid content-start gap-2">
                  <Label htmlFor={`student-suffix-${student.id}`}>Suffix</Label>
                  <Select id={`student-suffix-${student.id}`} value={draft.suffix} onChange={(event) => setDraft({ ...draft, suffix: event.target.value })}>
                    {SUFFIX_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                  </Select>
                  {draft.suffix === "Others" ? (
                    <>
                      <Label htmlFor={`student-custom-suffix-${student.id}`}>Other suffix <Required /></Label>
                      <Input
                        id={`student-custom-suffix-${student.id}`}
                        value={draft.customSuffix}
                        onChange={(event) => setDraft({ ...draft, customSuffix: event.target.value.slice(0, 5) })}
                        maxLength={5}
                        pattern="[A-Za-z.'-]{1,5}"
                        title="Use up to 5 letters, periods, or hyphens."
                        required
                        placeholder="Enter suffix"
                      />
                    </>
                  ) : null}
                </div>
                <Field id={`student-email-${student.id}`} label="Email" type="email" value={draft.email} maxLength={191} onChange={(email) => setDraft({ ...draft, email })} />
                <Field id={`student-phone-${student.id}`} label="Phone" type="tel" value={draft.phone} maxLength={16} inputMode="tel" pattern="[+]?[0-9]{7,15}" onChange={(phone) => setDraft({ ...draft, phone: sanitizePhoneInput(phone) })} />
                <Field
                  id={`student-school-year-${student.id}`}
                  label="Last school year attended"
                  value={draft.lastSchoolYearAttended}
                  maxLength={9}
                  pattern={SCHOOL_YEAR_PATTERN}
                  title={SCHOOL_YEAR_FORMAT_ERROR}
                  placeholder="2025-2026"
                  onChange={(lastSchoolYearAttended) => setDraft({ ...draft, lastSchoolYearAttended })}
                />
                <div className="grid content-start gap-2">
                  <Label htmlFor={`student-status-${student.id}`}>Student status</Label>
                  <Select id={`student-status-${student.id}`} value={draft.status} onChange={(event) => setDraft({ ...draft, status: event.target.value })}>
                    {enrollmentOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                  </Select>
                </div>
                <div className="grid content-start gap-2">
                  <Label htmlFor={`student-account-status-${student.id}`}>Account</Label>
                  <Select
                    id={`student-account-status-${student.id}`}
                    value={draft.registrationStatus}
                    disabled={student.registrationStatus !== "declined"}
                    onChange={(event) => setDraft({ ...draft, registrationStatus: event.target.value as StudentView["registrationStatus"] })}
                  >
                    <option value={student.registrationStatus}>
                      {student.registrationStatus === "pending" ? "On hold" : student.registrationStatus[0].toUpperCase() + student.registrationStatus.slice(1)}
                    </option>
                    {student.registrationStatus === "declined" ? <option value="approved">Approved</option> : null}
                  </Select>
                  {student.registrationStatus === "declined" ? <p className="text-xs text-slate-500">Declined accounts can be restored here.</p> : null}
                </div>
                {restoresAccount ? (
                  <div className="grid gap-2 sm:col-span-2">
                    <Label htmlFor={`student-approval-note-${student.id}`}>
                      Approval note sent by email <Required />
                    </Label>
                    <Textarea
                      id={`student-approval-note-${student.id}`}
                      value={draft.registrationNote}
                      onChange={(event) => setDraft({ ...draft, registrationNote: event.target.value })}
                      required
                      maxLength={2000}
                      rows={2}
                    />
                  </div>
                ) : null}
                <div className="grid gap-4 sm:col-span-2 sm:grid-cols-2">
                  <div className="grid content-start gap-2">
                    <Label htmlFor={`student-address-city-${student.id}`}>City / municipality</Label>
                    <Select
                      id={`student-address-city-${student.id}`}
                      value={draft.addressCity}
                      onChange={(event) => setDraft({ ...draft, addressCity: event.target.value, customAddressCity: "", addressBarangay: "" })}
                    >
                      <option value="">Select a city</option>
                      {CITY_NAMES.map((city) => <option key={city} value={city}>{city}</option>)}
                      <option value={OTHER_CITY}>Other</option>
                    </Select>
                    {draft.addressCity === OTHER_CITY ? (
                      <>
                        <Label htmlFor={`student-address-custom-city-${student.id}`}>City / municipality</Label>
                        <Input
                          id={`student-address-custom-city-${student.id}`}
                          value={draft.customAddressCity}
                          onChange={(event) => setDraft({ ...draft, customAddressCity: event.target.value })}
                          maxLength={100}
                          placeholder="Enter city or municipality"
                        />
                      </>
                    ) : null}
                  </div>
                  <div className="grid content-start gap-2">
                    <Label htmlFor={`student-address-barangay-${student.id}`}>Barangay</Label>
                    {draft.addressCity === OTHER_CITY ? (
                      <Input
                        id={`student-address-barangay-${student.id}`}
                        value={draft.addressBarangay}
                        onChange={(event) => setDraft({ ...draft, addressBarangay: event.target.value })}
                        maxLength={100}
                        placeholder="Enter barangay"
                      />
                    ) : (
                      <Select
                        id={`student-address-barangay-${student.id}`}
                        value={draft.addressBarangay}
                        disabled={!draft.addressCity}
                        onChange={(event) => setDraft({ ...draft, addressBarangay: event.target.value })}
                      >
                        <option value="">Select a barangay</option>
                        {barangaysFor(draft.addressCity).map((barangay) => <option key={barangay} value={barangay}>{barangay}</option>)}
                      </Select>
                    )}
                  </div>
                  <div className="grid gap-2 sm:col-span-2">
                    <Label htmlFor={`student-address-street-${student.id}`}>House no. / street</Label>
                    <Input
                      id={`student-address-street-${student.id}`}
                      value={draft.addressStreetLine}
                      onChange={(event) => setDraft({ ...draft, addressStreetLine: event.target.value })}
                      maxLength={500}
                      autoComplete="address-line1"
                      placeholder="123 Mabini St."
                    />
                  </div>
                </div>
              </fieldset>

              <footer className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-border bg-slate-50 px-5 py-4">
                <div>
                  <Button
                    type="button"
                    size="icon"
                    tone="ghost"
                    className="text-red-900 hover:bg-red-50 hover:text-red-950"
                    aria-label="Delete account"
                    title="Delete account"
                    onClick={() => setConfirmDeleteOpen(true)}
                    disabled={saving || deleting}
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </div>
                <div className="flex gap-2">
                  <Button type="button" tone="secondary" onClick={() => setOpen(false)} disabled={saving || deleting}>Cancel</Button>
                  <Button type="submit" tone="success" loading={saving} disabled={restoresAccount && !draft.registrationNote.trim()}>Save</Button>
                </div>
              </footer>
            </form>
          </section>
        </div>
      ) : null}

      <ConfirmDialog
        open={confirmDeleteOpen}
        title="Delete this account?"
        message="This permanently deletes the account together with its document requests and certificates. This cannot be undone."
        confirmLabel="Delete account"
        tone="danger"
        loading={deleting}
        onConfirm={remove}
        onCancel={() => setConfirmDeleteOpen(false)}
      />
    </>
  );
}

function Field({
  id,
  label,
  type = "text",
  value,
  maxLength,
  inputMode,
  pattern,
  title,
  placeholder,
  required = false,
  onChange,
}: {
  id: string;
  label: string;
  type?: string;
  value: string;
  maxLength?: number;
  inputMode?: InputHTMLAttributes<HTMLInputElement>["inputMode"];
  pattern?: string;
  title?: string;
  placeholder?: string;
  required?: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <div className="grid content-start gap-2">
      <Label htmlFor={id}>
        {label}
        {required ? <Required /> : null}
      </Label>
      <Input id={id} type={type} value={value} maxLength={maxLength} inputMode={inputMode} pattern={pattern} title={title} placeholder={placeholder} required={required} onChange={(event) => onChange(event.target.value)} />
    </div>
  );
}
