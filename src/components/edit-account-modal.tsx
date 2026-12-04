"use client";

import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { actionToast as toast } from "@/lib/action-toast";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Input, Label, Required, Select } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import type { UserView } from "@/lib/types";
import { sanitizeNameInput } from "@/lib/form-options";
import { SCHOOL_YEAR_FORMAT_ERROR, SCHOOL_YEAR_PATTERN } from "@/lib/school-year";

type EditableAccount = Pick<
  UserView,
  | "id"
  | "email"
  | "firstName"
  | "lastName"
  | "rawRole"
  | "studentId"
  | "studentType"
  | "lrn"
  | "currentSchoolYear"
  | "lastSchoolYearAttended"
>;

export function EditAccountModal({ account }: { account: EditableAccount }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const [copied, setCopied] = useState(false);
  const [email, setEmail] = useState(account.email);
  const [firstName, setFirstName] = useState(() => sanitizeNameInput(account.firstName));
  const [lastName, setLastName] = useState(() => sanitizeNameInput(account.lastName));
  const initialStudentStatus = account.studentType === "Alumni"
    ? "alumni"
    : account.studentType === "Transferee" ? "transferee" : "student";
  const [studentStatus, setStudentStatus] = useState<"student" | "alumni" | "transferee">(
    initialStudentStatus,
  );
  const [lrn, setLrn] = useState(account.lrn);
  const [currentSchoolYear, setCurrentSchoolYear] = useState(account.currentSchoolYear);
  const [lastSchoolYearAttended, setLastSchoolYearAttended] = useState(account.lastSchoolYearAttended);
  const [temporaryPassword, setTemporaryPassword] = useState("");
  const isStudent = account.rawRole === "student";
  const hasStudentRecord = Boolean(account.studentId);

  function show() {
    setEmail(account.email);
    setFirstName(sanitizeNameInput(account.firstName));
    setLastName(sanitizeNameInput(account.lastName));
    setStudentStatus(account.studentType === "Alumni" ? "alumni" : account.studentType === "Transferee" ? "transferee" : "student");
    setLrn(account.lrn);
    setCurrentSchoolYear(account.currentSchoolYear);
    setLastSchoolYearAttended(account.lastSchoolYearAttended);
    setTemporaryPassword("");
    setCopied(false);
    setDeleteConfirm(false);
    setOpen(true);
  }

  function close() {
    if (saving || resetting || deleting) return;
    setOpen(false);
    setTemporaryPassword("");
    setDeleteConfirm(false);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      const response = await fetch(`/api/users/${account.id}/details`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email,
          firstName,
          lastName,
          ...(isStudent && hasStudentRecord
            ? {
                lrn,
                studentStatus,
                currentSchoolYear: studentStatus === "student" ? currentSchoolYear : undefined,
                lastSchoolYearAttended: studentStatus === "alumni" ? lastSchoolYearAttended : undefined,
              }
            : {}),
        }),
      });
      const result = await response.json();
      if (!response.ok) {
        toast.error(result.error ?? "Unable to update the account.");
        return;
      }
      toast.success("Account updated.");
      setOpen(false);
      setTemporaryPassword("");
      router.refresh();
    } catch {
      toast.error("Unable to update the account. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  async function resetPassword() {
    if (resetting) return;
    setResetting(true);
    try {
      const response = await fetch(`/api/users/${account.id}/reset-password`, { method: "POST" });
      const result = await response.json();
      if (!response.ok) {
        toast.error(result.error ?? "Unable to reset the password.");
        return;
      }
      setTemporaryPassword(result.temporaryPassword);
      setCopied(false);
      toast.success("Password reset. The account owner must change it at next sign-in.");
      router.refresh();
    } catch {
      toast.error("Unable to reset the password. Check your connection and try again.");
    } finally {
      setResetting(false);
    }
  }

  async function copyPassword() {
    if (!temporaryPassword) return;
    try {
      await navigator.clipboard.writeText(temporaryPassword);
      setCopied(true);
      toast.message("Copied.");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Could not copy to clipboard.");
    }
  }

  async function deleteAccount() {
    if (deleting) return;
    setDeleting(true);
    try {
      const response = await fetch(`/api/users/${account.id}`, { method: "DELETE" });
      const result = await response.json();
      if (!response.ok) {
        toast.error(result.error ?? "Unable to delete the account.");
        return;
      }
      toast.success("Account deleted.");
      setOpen(false);
      setDeleteConfirm(false);
      router.refresh();
    } catch {
      toast.error("Unable to delete the account. Check your connection and try again.");
    } finally {
      setDeleting(false);
    }
  }

  return (
    <>
      <Button type="button" size="sm" tone="secondary" onClick={show}>Edit</Button>
      <Modal
        open={open}
        onClose={close}
        title={isStudent ? "Edit student account" : "Edit staff account"}
        description="Update account details and reset the temporary password if needed."
        className="max-w-2xl"
        disableEscapeClose={deleteConfirm}
      >
        <form onSubmit={save} className="space-y-5">
          <fieldset disabled={saving} className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-2">
              <Label htmlFor={`account-first-${account.id}`}>First name <Required /></Label>
              <Input id={`account-first-${account.id}`} value={firstName} onChange={(event) => setFirstName(sanitizeNameInput(event.target.value))} required maxLength={100} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor={`account-last-${account.id}`}>Last name <Required /></Label>
              <Input id={`account-last-${account.id}`} value={lastName} onChange={(event) => setLastName(sanitizeNameInput(event.target.value))} required maxLength={100} />
            </div>
            <div className="grid gap-2 sm:col-span-2">
              <Label htmlFor={`account-email-${account.id}`}>Email <Required /></Label>
              <Input id={`account-email-${account.id}`} type="email" value={email} onChange={(event) => setEmail(event.target.value)} required maxLength={191} />
            </div>
          </fieldset>

          {isStudent && hasStudentRecord ? (
            <section className="grid gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <h3 className="text-sm font-semibold text-slate-900">Student record</h3>
                <p className="mt-1 text-xs text-slate-500">Student status controls which school-year field is saved.</p>
              </div>
              <div className="grid content-start gap-2">
                <Label htmlFor={`account-student-status-${account.id}`}>Student status <Required /></Label>
                <Select
                  id={`account-student-status-${account.id}`}
                  value={studentStatus}
                  onChange={(event) => setStudentStatus(event.target.value as "student" | "alumni" | "transferee")}
                  disabled={saving}
                  required
                >
                  <option value="student">Current student</option>
                  <option value="alumni">Alumni</option>
                  <option value="transferee">Transferee</option>
                </Select>
              </div>
              <div className="grid content-start gap-2">
                <Label htmlFor={`account-lrn-${account.id}`}>
                  LRN {studentStatus === "student" ? <Required /> : <span className="font-normal text-slate-500">(optional)</span>}
                </Label>
                <Input
                  id={`account-lrn-${account.id}`}
                  value={lrn}
                  onChange={(event) => setLrn(event.target.value.replace(/\D/g, "").slice(0, 12))}
                  inputMode="numeric"
                  pattern={studentStatus === "student" ? "[0-9]{12}" : "[0-9]{12}"}
                  minLength={lrn ? 12 : undefined}
                  maxLength={12}
                  required={studentStatus === "student"}
                  disabled={saving}
                />
                {studentStatus === "alumni" ? <p className="text-xs text-slate-500">Leave blank if the alumnus no longer has their LRN.</p> : null}
              </div>
              <div className="grid gap-2 sm:col-span-2">
                {studentStatus === "alumni" ? (
                  <>
                    <Label htmlFor={`account-last-year-${account.id}`}>Last school year attended <Required /></Label>
                    <Input id={`account-last-year-${account.id}`} value={lastSchoolYearAttended} onChange={(event) => setLastSchoolYearAttended(event.target.value)} placeholder="2025-2026" maxLength={9} pattern={SCHOOL_YEAR_PATTERN} title={SCHOOL_YEAR_FORMAT_ERROR} required disabled={saving} />
                  </>
                ) : (
                  <>
                    <Label htmlFor={`account-current-year-${account.id}`}>Current school year <Required /></Label>
                    <Input id={`account-current-year-${account.id}`} value={currentSchoolYear} onChange={(event) => setCurrentSchoolYear(event.target.value)} placeholder="2026-2027" maxLength={9} pattern={SCHOOL_YEAR_PATTERN} title={SCHOOL_YEAR_FORMAT_ERROR} required disabled={saving} />
                  </>
                )}
              </div>
            </section>
          ) : null}

          <section className="rounded-xl border border-slate-200 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Password</h3>
                <p className="mt-1 text-xs text-slate-500">Generate a new temporary password for this account.</p>
              </div>
              <Button type="button" size="sm" tone="secondary" onClick={resetPassword} loading={resetting} disabled={saving}>
                Reset password
              </Button>
            </div>
            {temporaryPassword ? (
              <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50/70 p-3.5">
                <p role="status" className="text-xs font-medium text-amber-900">Password reset. Share this temporary password with the account owner; it must be changed at next sign-in.</p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <code className="min-w-0 break-all rounded bg-white px-2.5 py-1.5 text-sm font-semibold text-slate-900">{temporaryPassword}</code>
                  <Button type="button" size="sm" tone="secondary" onClick={copyPassword}>{copied ? "Copied" : "Copy password"}</Button>
                </div>
              </div>
            ) : null}
          </section>

          <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
            <Button type="button" tone="secondary" onClick={close} disabled={saving || resetting || deleting}>Cancel</Button>
            <Button
              type="button"
              size="icon"
              tone="danger"
              aria-label="Delete account"
              title="Delete account"
              onClick={() => setDeleteConfirm(true)}
              disabled={saving || resetting || deleting}
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
            </Button>
            <Button type="submit" tone="success" loading={saving} disabled={isStudent && !hasStudentRecord}>Save changes</Button>
          </div>
        </form>
      </Modal>
      <ConfirmDialog
        open={deleteConfirm}
        title={`Delete ${account.firstName} ${account.lastName}'s account?`}
        message="This action permanently removes the account and its records. It cannot be undone."
        confirmLabel="Delete account"
        cancelLabel="Keep account"
        tone="danger"
        loading={deleting}
        onConfirm={deleteAccount}
        onCancel={() => { if (!deleting) setDeleteConfirm(false); }}
      >
        <div className="rounded-lg border border-red-200 bg-red-50/70 p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-red-900">The following will be deleted</p>
          <ul className="mt-2 space-y-1.5 text-sm leading-5 text-red-900">
            <li>Login access and profile</li>
            <li>Document requests, certificates, and request history</li>
          </ul>
        </div>
      </ConfirmDialog>
    </>
  );
}
