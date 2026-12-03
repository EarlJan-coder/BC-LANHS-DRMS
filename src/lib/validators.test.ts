import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { certificateOverrideSchema, documentRequestSchema, passwordChangeSchema, profileUpdateSchema, refineSchoolYearStatus, registrationDecisionSchema, studentRecordSchema, userCreateSchema } from "@/lib/validators";
import { currentCalendarYear, isAllowedCurrentSchoolYear, latestAllowedSchoolYear } from "@/lib/school-year";

describe("current school year limit", () => {
  it("accepts the current and previous consecutive school-year ranges", () => {
    const year = 2026;
    assert.equal(isAllowedCurrentSchoolYear("2026-2027", year), true);
    assert.equal(isAllowedCurrentSchoolYear("2025-2026", year), true);
  });

  it("rejects a school year starting beyond the current year or a malformed range", () => {
    assert.equal(isAllowedCurrentSchoolYear("2027-2028", 2026), false);
    assert.equal(isAllowedCurrentSchoolYear("2026-2028", 2026), false);
    assert.equal(isAllowedCurrentSchoolYear("2026/2027", 2026), false);
  });

  it("allows the dynamic maximum and rejects the following school year in registration validation", () => {
    const year = currentCalendarYear();
    assert.equal(isAllowedCurrentSchoolYear(latestAllowedSchoolYear(year), year), true);
    assert.equal(isAllowedCurrentSchoolYear(`${year + 1}-${year + 2}`, year), false);
  });
});

describe("refineSchoolYearStatus", () => {
  function issues(values: Parameters<typeof refineSchoolYearStatus>[0]) {
    const issues: { path: PropertyKey[]; message: string }[] = [];
    const ctx = {
      addIssue: (issue: unknown) => {
        if (typeof issue === "string") issues.push({ path: [], message: issue });
        else if (typeof issue === "object" && issue !== null) {
          const detail = issue as { path?: PropertyKey[]; message?: string };
          issues.push({ path: detail.path ?? [], message: detail.message ?? "" });
        }
      },
    } as unknown as Parameters<typeof refineSchoolYearStatus>[1];
    refineSchoolYearStatus(values, ctx);
    return issues;
  }
  it("rejects a student without a current school year", () => assert.deepEqual(issues({ studentStatus: "student", currentSchoolYear: "", lastSchoolYearAttended: "" }), [{ path: ["currentSchoolYear"], message: "Enter your current school year." }]));
  it("accepts a student with a current school year", () => assert.deepEqual(issues({ studentStatus: "student", currentSchoolYear: "2026-2027" }), []));
  it("rejects alumni without a last school year attended", () => assert.deepEqual(issues({ studentStatus: "alumni", lastSchoolYearAttended: "   " }), [{ path: ["lastSchoolYearAttended"], message: "Last school year attended is required." }]));
  it("accepts alumni with a last school year attended", () => assert.deepEqual(issues({ studentStatus: "alumni", lastSchoolYearAttended: "2025-2026" }), []));
  it("does not require last school year for students", () => assert.deepEqual(issues({ studentStatus: "student", currentSchoolYear: "2026-2027", lastSchoolYearAttended: "" }), []));
});

describe("passwordChangeSchema", () => {
  it("rejects a new password missing any required character class", () => {
    assert.throws(() => passwordChangeSchema.parse({ currentPassword: "Oldpassw0rd!", newPassword: "Newpassw0rd1" }), /symbol/i);
    assert.throws(() => passwordChangeSchema.parse({ currentPassword: "Oldpassw0rd!", newPassword: "Newpassword!" }), /number/i);
    assert.throws(() => passwordChangeSchema.parse({ currentPassword: "Oldpassw0rd!", newPassword: "newpassword1!" }), /uppercase/i);
    assert.throws(() => passwordChangeSchema.parse({ currentPassword: "Oldpassw0rd!", newPassword: "NEWPASSWORD1!" }), /lowercase/i);
  });

  it("still rejects a new password shorter than eight characters", () => {
    assert.throws(() => passwordChangeSchema.parse({ currentPassword: "Oldpassw0rd!", newPassword: "Ab1!xyz" }), /8 to 72 characters/i);
  });

  it("accepts a strong new password", () => {
    const parsed = passwordChangeSchema.parse({ currentPassword: "Oldpassw0rd!", newPassword: "Str0ng!Password" });
    assert.equal(parsed.newPassword, "Str0ng!Password");
  });
});

describe("documentRequestSchema", () => {
  it("no longer takes school year needed — it is snapshotted from the profile", () => {
    const parsed = documentRequestSchema.parse({
      documentType: "Form 137",
      purpose: "College scholarship application requirement",
      gradeLevelNeeded: "12",
      strandNeeded: "ABM",
      schoolYearNeeded: "2026-2027",
    });
    assert.equal("schoolYearNeeded" in parsed, false);
  });

  it("still requires document type, purpose, and grade level", () => {
    assert.throws(() => documentRequestSchema.parse({ purpose: "x".repeat(11), gradeLevelNeeded: "10" }));
    assert.throws(() => documentRequestSchema.parse({ documentType: "Form 137", gradeLevelNeeded: "10" }));
    assert.throws(() => documentRequestSchema.parse({ documentType: "Form 137", purpose: "Too short" }));
    assert.throws(() => documentRequestSchema.parse({ documentType: "Form 137", purpose: "x".repeat(11) }));
  });

  it("caps purpose and remarks so the printed slip stays bounded", () => {
    assert.throws(
      () => documentRequestSchema.parse({ documentType: "Form 137", purpose: "x".repeat(2001), gradeLevelNeeded: "10" }),
      /2000 characters or fewer/i,
    );
    assert.throws(
      () =>
        documentRequestSchema.parse({
          documentType: "Form 137",
          purpose: "x".repeat(11),
          gradeLevelNeeded: "10",
          remarks: "y".repeat(2001),
        }),
      /2000 characters or fewer/i,
    );
  });

  it("trims purpose and rejects whitespace-only answers", () => {
    assert.throws(
      () => documentRequestSchema.parse({ documentType: "Form 137", purpose: " ".repeat(11), gradeLevelNeeded: "10" }),
      /at least 10 characters/i,
    );
    const parsed = documentRequestSchema.parse({
      documentType: "Form 137",
      purpose: "  Scholarship application requirement  ",
      gradeLevelNeeded: "10",
    });
    assert.equal(parsed.purpose, "Scholarship application requirement");
  });

  it("rejects grades outside the 7-12 dropdown", () => {
    assert.throws(() =>
      documentRequestSchema.parse({ documentType: "Form 137", purpose: "x".repeat(11), gradeLevelNeeded: "Grade 12" }),
    );
    assert.throws(() =>
      documentRequestSchema.parse({ documentType: "Form 137", purpose: "x".repeat(11), gradeLevelNeeded: "13" }),
    );
  });

  it("requires a strand for grades 11 and 12", () => {
    for (const gradeLevelNeeded of ["11", "12"]) {
      assert.throws(() =>
        documentRequestSchema.parse({ documentType: "Form 137", purpose: "x".repeat(11), gradeLevelNeeded }),
      );
    }
    const parsed = documentRequestSchema.parse({
      documentType: "Form 137",
      purpose: "x".repeat(11),
      gradeLevelNeeded: "11",
      strandNeeded: "HUMSS",
    });
    assert.equal(parsed.strandNeeded, "HUMSS");
  });

  it("rejects unknown strands and stores no strand for grades 7-10", () => {
    assert.throws(() =>
      documentRequestSchema.parse({
        documentType: "Form 137",
        purpose: "x".repeat(11),
        gradeLevelNeeded: "12",
        strandNeeded: "STEM",
      }),
    );
    const parsed = documentRequestSchema.parse({
      documentType: "Form 137",
      purpose: "x".repeat(11),
      gradeLevelNeeded: "9",
      strandNeeded: "ABM",
      sectionNeeded: "Sampaguita",
    });
    assert.equal(parsed.strandNeeded, "");
    assert.equal(parsed.sectionNeeded, "Sampaguita");
  });
});

describe("certificateOverrideSchema", () => {
  it("accepts the eight editable content fields", () => {
    const parsed = certificateOverrideSchema.parse({
      studentName: "Juan Dela Cruz",
      gradeLevel: "11",
      strand: "ABM",
      section: "Sampaguita",
      purpose: "Scholarship application",
      dateGenerated: "2026-10-24",
    });
    assert.deepEqual(parsed, {
      studentName: "Juan Dela Cruz",
      gradeLevel: "11",
      strand: "ABM",
      section: "Sampaguita",
      purpose: "Scholarship application",
      dateGenerated: new Date("2026-10-24"),
    });
  });

  it("trims string fields and treats empty strings as clearing the override", () => {
    const parsed = certificateOverrideSchema.parse({
      studentName: "  Juan Dela Cruz  ",
      gradeLevel: "",
      section: "   ",
      purpose: "  Scholarship application  ",
    });
    assert.equal(parsed.studentName, "Juan Dela Cruz");
    // Empty/whitespace strings clear the override (fall back to the record value).
    assert.equal(parsed.gradeLevel, undefined);
    assert.equal(parsed.section, undefined);
    assert.equal(parsed.purpose, "Scholarship application");
  });

  it("accepts signatory names and blanks them like the other fields", () => {
    const parsed = certificateOverrideSchema.parse({
      studentName: "Juan Dela Cruz",
      registrarName: "  Ana Reyes ",
      principalName: "   ",
    });
    assert.equal(parsed.registrarName, "Ana Reyes");
    // A blank signatory name clears back to printing no name at all.
    assert.equal(parsed.principalName, undefined);
  });

  it("rejects a signatory name longer than the column allows", () => {
    assert.throws(() => certificateOverrideSchema.parse({ registrarName: "X".repeat(201) }));
    assert.throws(() => certificateOverrideSchema.parse({ principalName: "X".repeat(201) }));
  });

  it("strips non-editable fields (school year, certificate number, certificate type)", () => {
    const parsed = certificateOverrideSchema.parse({
      studentName: "Juan Dela Cruz",
      schoolYear: "2026-2027",
      certificateNumber: "CERT-123",
      certificateType: "good-moral",
    });
    assert.equal("schoolYear" in parsed, false);
    assert.equal("certificateNumber" in parsed, false);
    assert.equal("certificateType" in parsed, false);
  });

  it("rejects an invalid date", () => {
    assert.throws(() => certificateOverrideSchema.parse({ dateGenerated: "not-a-date" }));
  });
});

describe("registrationDecisionSchema", () => {
  it("allows an approval with a blank note", () => {
    const parsed = registrationDecisionSchema.parse({ decision: "approved", note: "   " });
    assert.deepEqual(parsed, { decision: "approved", note: "" });
  });

  it("defaults a missing note to an empty string", () => {
    assert.deepEqual(registrationDecisionSchema.parse({ decision: "approved" }), {
      decision: "approved",
      note: "",
    });
  });

  it("requires a reason when declining", () => {
    assert.throws(
      () => registrationDecisionSchema.parse({ decision: "declined", note: "   " }),
      /reason is required/i,
    );
    assert.throws(() => registrationDecisionSchema.parse({ decision: "declined" }), /reason is required/i);
    assert.deepEqual(registrationDecisionSchema.parse({ decision: "declined", note: "Wrong LRN submitted." }), {
      decision: "declined",
      note: "Wrong LRN submitted.",
    });
  });

  it("still rejects an unknown decision or an over-long note", () => {
    assert.throws(() => registrationDecisionSchema.parse({ decision: "pending", note: "" }));
    assert.throws(() => registrationDecisionSchema.parse({ decision: "approved", note: "x".repeat(2001) }));
  });
});

describe("profileUpdateSchema", () => {
  it("accepts the last school year and structured address fields", () => {
    const parsed = profileUpdateSchema.parse({
      lastSchoolYearAttended: " 2025-2026 ",
      addressCity: " Tanza ",
      addressBarangay: " Biga ",
      addressStreetLine: " 123 Mabini St. ",
    });
    assert.deepEqual(parsed, {
      lastSchoolYearAttended: "2025-2026",
      addressCity: "Tanza",
      addressBarangay: "Biga",
      addressStreetLine: "123 Mabini St.",
    });
  });

  it("rejects a blank last school year or address part", () => {
    assert.throws(() => profileUpdateSchema.parse({ lastSchoolYearAttended: "   " }));
    assert.throws(() => profileUpdateSchema.parse({ addressCity: "Tanza", addressBarangay: " " }));
    assert.throws(() => profileUpdateSchema.parse({ addressStreetLine: "" }));
  });

  it("caps the last school year at 40 characters", () => {
    assert.throws(() => profileUpdateSchema.parse({ lastSchoolYearAttended: "x".repeat(41) }));
  });

  it("rejects a city or barangay outside the static dataset", () => {
    assert.throws(
      () => profileUpdateSchema.parse({ addressCity: "Nowhereville", addressBarangay: "Aguado" }),
      /city/i,
    );
    assert.throws(
      () => profileUpdateSchema.parse({ addressCity: "Tanza", addressBarangay: "Milagrosa" }),
      /barangay/i,
    );
    assert.doesNotThrow(() =>
      profileUpdateSchema.parse({ addressCity: "Tanza", addressBarangay: "Biga", addressStreetLine: "123 Mabini St." }),
    );
  });

  it("keeps contact number and email optional", () => {
    assert.deepEqual(profileUpdateSchema.parse({}), {});
    assert.deepEqual(profileUpdateSchema.parse({ contactNumber: "09171234567" }), {
      contactNumber: "09171234567",
    });
  });

  it("accepts empty optional birth date and validates provided personal fields", () => {
    assert.equal(profileUpdateSchema.safeParse({ birthDate: "", gender: "Female", middleName: "C" }).success, true);
    assert.equal(profileUpdateSchema.safeParse({ birthDate: "not-a-date" }).success, false);
  });
});

describe("userCreateSchema student LRN rules", () => {
  const base = { email: "student@example.test", firstName: "Jamie", lastName: "Santos", role: "student" as const };
  it("requires LRN for student accounts by default", () => {
    assert.equal(userCreateSchema.safeParse(base).success, false);
    assert.equal(userCreateSchema.safeParse({ ...base, studentStatus: "student" }).success, false);
  });
  it("allows alumni accounts without LRN", () => {
    assert.equal(userCreateSchema.safeParse({ ...base, studentStatus: "alumni" }).success, true);
  });
});

describe("studentRecordSchema", () => {
  const base = { lrn: "123456789012", firstName: "Jamie", lastName: "Santos" };

  it("accepts an optional last school year attended and trims it", () => {
    const parsed = studentRecordSchema.parse({ ...base, lastSchoolYearAttended: " 2025-2026 " });
    assert.equal(parsed.lastSchoolYearAttended, "2025-2026");
    assert.equal(studentRecordSchema.parse(base).lastSchoolYearAttended, undefined);
  });

  it("rejects an over-long last school year attended", () => {
    assert.throws(() => studentRecordSchema.parse({ ...base, lastSchoolYearAttended: "x".repeat(41) }));
  });
});
