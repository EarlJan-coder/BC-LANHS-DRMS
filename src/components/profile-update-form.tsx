"use client";

import { Pencil, Save } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { actionToast as toast } from "@/lib/action-toast";
import { Button } from "@/components/ui/button";
import { Input, Label, Required, Select } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { CITY_NAMES, barangaysFor, parseAddress } from "@/lib/ph-address";
import { sanitizeNameInput, sanitizePhoneInput, SUFFIX_OPTIONS, suffixOptionValue } from "@/lib/form-options";
import { SCHOOL_YEAR_FORMAT_ERROR, SCHOOL_YEAR_PATTERN } from "@/lib/school-year";

const OTHER_CITY = "__other__";

export function ProfileUpdateForm({
  firstName,
  middleName,
  lastName,
  suffix,
  email,
  contactNumber,
  address,
  lastSchoolYearAttended,
  hasStudentRecord,
  triggerClassName,
}: {
  firstName: string;
  middleName: string;
  lastName: string;
  suffix: string;
  email: string;
  contactNumber: string;
  address: string;
  lastSchoolYearAttended: string;
  hasStudentRecord: boolean;
  triggerClassName?: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formVersion, setFormVersion] = useState(0);
  const [suffixChoice, setSuffixChoice] = useState(suffixOptionValue(suffix));
  const [customSuffix, setCustomSuffix] = useState(suffixOptionValue(suffix) === "Others" ? suffix.slice(0, 5) : "");
  const initialAddress = parseAddress(editableValue(address));
  const initialCityIsCustom = Boolean(initialAddress.city && !CITY_NAMES.includes(initialAddress.city));
  const [addressCity, setAddressCity] = useState(initialCityIsCustom ? OTHER_CITY : initialAddress.city);
  const [customCity, setCustomCity] = useState(initialCityIsCustom ? initialAddress.city : "");
  const [addressBarangay, setAddressBarangay] = useState(initialAddress.barangay);
  const [addressStreetLine, setAddressStreetLine] = useState(initialAddress.streetLine);
  const addressCityValue = addressCity === OTHER_CITY ? customCity : addressCity;

  // Address fields are only required (and only sent) once the student starts
  // editing the address. A legacy free-text address must not block editing
  // the school year — the whole point of the no_school_year unblock flow.
  const addressDirty =
    addressCityValue !== initialAddress.city ||
    addressBarangay !== initialAddress.barangay ||
    addressStreetLine !== initialAddress.streetLine;

  function openModal() {
    const latestAddress = parseAddress(editableValue(address));
    const latestCityIsCustom = Boolean(latestAddress.city && !CITY_NAMES.includes(latestAddress.city));
    setAddressCity(latestCityIsCustom ? OTHER_CITY : latestAddress.city);
    setCustomCity(latestCityIsCustom ? latestAddress.city : "");
    setAddressBarangay(latestAddress.barangay);
    setAddressStreetLine(latestAddress.streetLine);
    setSuffixChoice(suffixOptionValue(suffix));
    setCustomSuffix(suffixOptionValue(suffix) === "Others" ? suffix.slice(0, 5) : "");
    setFormVersion((version) => version + 1);
    setOpen(true);
  }

  function closeModal() {
    if (saving) return;
    setOpen(false);
  }

  // onSubmit (not <form action>): form actions suppress mid-flight state and
  // auto-reset uncontrolled fields on completion (same fix as auth-form).
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    const formData = new FormData(event.currentTarget);
    try {
      const response = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          firstName: formData.get("firstName"),
          middleName: formData.get("middleName") ?? undefined,
          lastName: formData.get("lastName"),
          suffix: suffixChoice === "Others" ? customSuffix : suffixChoice,
          contactNumber: formData.get("contactNumber") ?? undefined,
          email: formData.get("email") ?? undefined,
          lastSchoolYearAttended: formData.get("lastSchoolYearAttended") ?? undefined,
          ...(addressDirty
            ? {
                addressCity: addressCityValue,
                addressCityCustom: addressCity === OTHER_CITY,
                addressBarangay,
                addressStreetLine,
              }
            : {}),
        }),
      });
      const data = await response.json();

      if (!response.ok) {
        toast.error(data.error ?? "Unable to update profile.");
        return;
      }

      toast.success("Profile updated.");
      setOpen(false);
      router.refresh();
    } catch {
      toast.error("Unable to update profile. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  function editableValue(value: string) {
    return value === "Not set" || value.includes("student profile") ? "" : value;
  }

  return (
    <>
      <Button type="button" tone="secondary" size="sm" className={triggerClassName} onClick={openModal} aria-label="Edit profile">
        <Pencil className="h-4 w-4" aria-hidden />
        Edit
      </Button>

      <Modal
        open={open}
        onClose={closeModal}
        title="Edit profile details"
        description="Update your contact, address, and school year details."
        className="max-w-2xl"
      >
            <form key={formVersion} onSubmit={submit} className="space-y-5">
              <fieldset disabled={saving} className="contents">
                <div className="grid gap-4">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="grid content-start gap-2">
                      <Label htmlFor="profile-firstName">First name <Required /></Label>
                      <Input id="profile-firstName" name="firstName" defaultValue={sanitizeNameInput(firstName)} maxLength={100} required onChange={(event) => { event.currentTarget.value = sanitizeNameInput(event.currentTarget.value); }} />
                    </div>
                    <div className="grid content-start gap-2">
                      <Label htmlFor="profile-middleName">Middle name</Label>
                      <Input id="profile-middleName" name="middleName" defaultValue={sanitizeNameInput(middleName)} maxLength={60} disabled={!hasStudentRecord} onChange={(event) => { event.currentTarget.value = sanitizeNameInput(event.currentTarget.value); }} />
                    </div>
                    <div className="grid content-start gap-2">
                      <Label htmlFor="profile-lastName">Last name <Required /></Label>
                      <Input id="profile-lastName" name="lastName" defaultValue={sanitizeNameInput(lastName)} maxLength={100} required onChange={(event) => { event.currentTarget.value = sanitizeNameInput(event.currentTarget.value); }} />
                    </div>
                    <div className="grid content-start gap-2">
                      <Label htmlFor="profile-suffix">Suffix</Label>
                      <Select id="profile-suffix" name="suffix" value={suffixChoice} onChange={(event) => setSuffixChoice(event.target.value)} disabled={!hasStudentRecord}>
                        {SUFFIX_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                      </Select>
                      {suffixChoice === "Others" ? (
                        <>
                          <Label htmlFor="profile-customSuffix">Other suffix <Required /></Label>
                          <Input
                            id="profile-customSuffix"
                            value={customSuffix}
                            onChange={(event) => setCustomSuffix(event.target.value.slice(0, 5))}
                            maxLength={5}
                            pattern="[A-Za-z.'-]{1,5}"
                            title="Use up to 5 letters, periods, or hyphens."
                            required
                            disabled={!hasStudentRecord}
                            placeholder="Enter suffix"
                          />
                        </>
                      ) : null}
                    </div>
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor="profile-lastSchoolYearAttended">
                      Last school year attended <Required />
                    </Label>
                    <Input
                      id="profile-lastSchoolYearAttended"
                      name="lastSchoolYearAttended"
                      defaultValue={editableValue(lastSchoolYearAttended)}
                      placeholder="2025-2026"
                      maxLength={9}
                      pattern={SCHOOL_YEAR_PATTERN}
                      title={SCHOOL_YEAR_FORMAT_ERROR}
                      required
                      disabled={!hasStudentRecord}
                    />
                  </div>

                  <div className="grid gap-2 sm:grid-cols-2">
                    <div className="grid content-start gap-2">
                      <Label htmlFor="profile-addressCity">
                        City {addressDirty ? <Required /> : null}
                      </Label>
                      <Select
                        id="profile-addressCity"
                        name="addressCitySelection"
                        required={addressDirty}
                        disabled={!hasStudentRecord}
                        value={addressCity}
                        onChange={(event) => {
                          setAddressCity(event.target.value);
                          setCustomCity("");
                          setAddressBarangay("");
                        }}
                      >
                        <option value="" disabled>
                          Select a city
                        </option>
                        {CITY_NAMES.map((city) => (
                          <option key={city} value={city}>
                            {city}
                          </option>
                        ))}
                        <option value={OTHER_CITY}>Other</option>
                      </Select>
                      {addressCity === OTHER_CITY ? (
                        <>
                          <Label htmlFor="profile-addressCityOther">
                            City / municipality {addressDirty ? <Required /> : null}
                          </Label>
                          <Input
                            id="profile-addressCityOther"
                            value={customCity}
                            onChange={(event) => setCustomCity(event.target.value)}
                            maxLength={100}
                            required={addressDirty}
                            disabled={!hasStudentRecord}
                            placeholder="Enter your city or municipality"
                          />
                        </>
                      ) : null}
                    </div>
                    <div className="grid content-start gap-2">
                      <Label htmlFor="profile-addressBarangay">
                        Barangay {addressDirty ? <Required /> : null}
                      </Label>
                      {addressCity === OTHER_CITY ? (
                        <Input
                          id="profile-addressBarangay"
                          name="addressBarangay"
                          value={addressBarangay}
                          onChange={(event) => setAddressBarangay(event.target.value)}
                          maxLength={100}
                          required={addressDirty}
                          disabled={!hasStudentRecord}
                          placeholder="Enter your barangay"
                        />
                      ) : (
                        <Select
                          id="profile-addressBarangay"
                          name="addressBarangay"
                          required={addressDirty}
                          disabled={!hasStudentRecord || !addressCity}
                          value={addressBarangay}
                          onChange={(event) => setAddressBarangay(event.target.value)}
                        >
                          <option value="" disabled>
                            {addressCity ? "Select a barangay" : "Select a city first"}
                          </option>
                          {barangaysFor(addressCity).map((barangay) => (
                            <option key={barangay} value={barangay}>
                              {barangay}
                            </option>
                          ))}
                        </Select>
                      )}
                    </div>
                  </div>

                  <div className="grid gap-2">
                    <Label htmlFor="profile-addressStreetLine">
                      House no. / street {addressDirty ? <Required /> : null}
                    </Label>
                    <Input
                      id="profile-addressStreetLine"
                      name="addressStreetLine"
                      autoComplete="address-line1"
                      maxLength={500}
                      required={addressDirty}
                      disabled={!hasStudentRecord}
                      value={addressStreetLine}
                      onChange={(event) => setAddressStreetLine(event.target.value)}
                      placeholder="123 Mabini St."
                    />
                  </div>

                  <div className="grid gap-2">
                    <Label htmlFor="profile-contactNumber">Contact number</Label>
                    <Input
                      id="profile-contactNumber"
                      name="contactNumber"
                      type="tel"
                      defaultValue={sanitizePhoneInput(editableValue(contactNumber))}
                      inputMode="tel"
                      pattern="[+]?[0-9]{7,15}"
                      title="Enter 7 to 15 digits, with an optional + at the start."
                      maxLength={16}
                      onChange={(event) => { event.currentTarget.value = sanitizePhoneInput(event.currentTarget.value); }}
                      disabled={!hasStudentRecord}
                    />
                  </div>
                  {!hasStudentRecord ? (
                    <p className="text-sm text-slate-500">
                      Contact the registrar to link your student record before updating your details.
                    </p>
                  ) : null}
                  <div className="grid gap-2">
                    <Label htmlFor="profile-email">Email <Required /></Label>
                    <Input id="profile-email" name="email" type="email" defaultValue={editableValue(email)} maxLength={191} required />
                    <p className="text-xs text-slate-500">You will use this email to sign in.</p>
                  </div>
                </div>
              </fieldset>

              <div className="flex flex-col-reverse gap-2 border-t border-border pt-4 sm:flex-row sm:justify-end">
                <Button type="button" tone="secondary" onClick={closeModal} disabled={saving}>
                  Cancel
                </Button>
                <Button type="submit" tone="success" loading={saving}>
                  {saving ? null : <Save className="h-4 w-4" aria-hidden />}
                  {saving ? "Saving…" : "Save changes"}
                </Button>
              </div>
            </form>
      </Modal>
    </>
  );
}
