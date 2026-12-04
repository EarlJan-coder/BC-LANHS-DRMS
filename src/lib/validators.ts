import { z } from "zod";
import { requestStatusEnum } from "@/db/schema";
import { GRADE_LEVELS, SHS_STRANDS } from "@/lib/constants";
import { PASSWORD_REQUIREMENTS } from "@/lib/password-policy";
import { CITIES } from "@/lib/ph-address";
import { currentSchoolYearError, isAllowedCurrentSchoolYear, isValidSchoolYear, SCHOOL_YEAR_FORMAT_ERROR } from "@/lib/school-year";
import { NAME_WITHOUT_NUMBERS, SUFFIX_VALUES } from "@/lib/form-options";

const phoneNumberSchema = z
  .string()
  .trim()
  .regex(/^(?:\+?[0-9]{7,15})?$/, "Enter 7 to 15 digits, with an optional + at the start.")
  .optional();

export const suffixValueSchema = z.union([
  z.enum(SUFFIX_VALUES).transform((value) => value === "None" ? "" : value),
  z.string().trim().min(1).max(5, "Custom suffixes must be 5 characters or fewer.").regex(/^[\p{L}\p{M}.'-]+$/u, "Use letters, periods, or hyphens for a custom suffix."),
]);
const suffixSchema = suffixValueSchema;

/**
 * Server-side guard for the cascading City → Barangay selects. Custom city
 * entries are accepted only when the caller explicitly marks that path.
 */
export function refineAddressParts(
  values: { addressCity?: string; addressBarangay?: string; addressCityCustom?: boolean },
  ctx: z.RefinementCtx,
) {
  if (!values.addressCity) return;
  if (values.addressCityCustom) return;
  const barangays = CITIES[values.addressCity];
  if (!barangays) {
    ctx.addIssue({ code: "custom", path: ["addressCity"], message: "Select a city from the list." });
    return;
  }
  if (values.addressBarangay && !barangays.includes(values.addressBarangay)) {
    ctx.addIssue({
      code: "custom",
      path: ["addressBarangay"],
      message: "Select a barangay from the list.",
    });
  }
}

export function refineSchoolYearStatus(
  values: { studentStatus?: string; currentSchoolYear?: string; lastSchoolYearAttended?: string },
  ctx: z.RefinementCtx,
): void {
  if (values.studentStatus === "student" && !values.currentSchoolYear?.trim()) {
    ctx.addIssue({ code: "custom", path: ["currentSchoolYear"], message: "Enter your current school year." });
  } else if (values.studentStatus === "student" && !isAllowedCurrentSchoolYear(values.currentSchoolYear ?? "")) {
    ctx.addIssue({ code: "custom", path: ["currentSchoolYear"], message: currentSchoolYearError() });
  }
  if (values.studentStatus === "alumni") {
    if (!values.lastSchoolYearAttended?.trim()) {
      ctx.addIssue({ code: "custom", path: ["lastSchoolYearAttended"], message: "Last school year attended is required." });
    } else if (!isValidSchoolYear(values.lastSchoolYearAttended)) {
      ctx.addIssue({ code: "custom", path: ["lastSchoolYearAttended"], message: SCHOOL_YEAR_FORMAT_ERROR });
    }
  }
}

const optionalLastSchoolYearSchema = z
  .string()
  .trim()
  .max(9, "School year must use the YYYY-YYYY format.")
  .refine((value) => value === "" || isValidSchoolYear(value), SCHOOL_YEAR_FORMAT_ERROR)
  .optional();

/** Grades 11-12 are senior high: they require a strand and use the SHS certificate wording. */
export function isSeniorHighGrade(gradeLevel: string): boolean {
  return gradeLevel === "11" || gradeLevel === "12";
}

export const documentRequestSchema = z
  .object({
    documentType: z.string().min(2, "Select a document type."),
    purpose: z.string().trim().min(10, "Please describe the request purpose in at least 10 characters.").max(2000, "Purpose must be 2000 characters or fewer."),
    gradeLevelNeeded: z.string().trim().max(40),
    strandNeeded: z.string().trim().max(40, "Strand must be 40 characters or fewer.").optional().default(""),
    sectionNeeded: z.string().trim().max(40, "Section must be 40 characters or fewer.").optional().default(""),
    remarks: z.string().trim().max(2000, "Remarks must be 2000 characters or fewer.").optional(),
  })
  .superRefine((values, ctx) => {
    if (!GRADE_LEVELS.includes(values.gradeLevelNeeded)) {
      ctx.addIssue({
        code: "custom",
        path: ["gradeLevelNeeded"],
        message: "Select a grade level from 7 to 12.",
      });
      return;
    }
    if (isSeniorHighGrade(values.gradeLevelNeeded)) {
      if (!values.strandNeeded) {
        ctx.addIssue({
          code: "custom",
          path: ["strandNeeded"],
          message: "Select a strand for grade 11 or 12.",
        });
      } else if (!SHS_STRANDS.includes(values.strandNeeded)) {
        ctx.addIssue({
          code: "custom",
          path: ["strandNeeded"],
          message: "Select a valid strand.",
        });
      }
    }
  })
  .transform((values) => ({
    // A strand only applies to senior high requests; anything else is stored empty.
    ...values,
    strandNeeded: isSeniorHighGrade(values.gradeLevelNeeded) ? values.strandNeeded : "",
  }));

export const updateRequestStatusSchema = z.object({
  status: z.enum(requestStatusEnum.enumValues),
  remarks: z.string().optional(),
  registrarRemarks: z.string().optional(),
  rejectionReason: z.string().optional(),
});

// Student self-service profile edit. Address parts are composed server-side
// into students.address; each part is optional but must be non-blank when sent
// (the form sends all three together — the service rejects partial addresses).
export const profileUpdateSchema = z.object({
  firstName: z.string().trim().min(1, "First name is required.").max(100).regex(NAME_WITHOUT_NUMBERS, "Names cannot contain numbers.").optional(),
  middleName: z.string().trim().max(60).regex(NAME_WITHOUT_NUMBERS, "Names cannot contain numbers.").optional(),
  lastName: z.string().trim().min(1, "Last name is required.").max(100).regex(NAME_WITHOUT_NUMBERS, "Names cannot contain numbers.").optional(),
  suffix: suffixSchema.optional(),
  birthDate: z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Enter a valid birth date."), z.literal("")]).optional(),
  gender: z.string().trim().max(30).optional(),
  contactNumber: phoneNumberSchema,
  email: z.string().trim().toLowerCase().email("Enter a valid email address.").max(191).optional(),
  lastSchoolYearAttended: z
    .string()
    .trim()
    .min(1, "Last school year attended is required.")
    .max(9, "Last school year attended must use the YYYY-YYYY format.")
    .refine(isValidSchoolYear, SCHOOL_YEAR_FORMAT_ERROR)
    .optional(),
  addressCity: z.string().trim().min(1, "City is required.").max(100).optional(),
  addressCityCustom: z.boolean().optional(),
  addressBarangay: z.string().trim().min(1, "Barangay is required.").max(100).optional(),
  addressStreetLine: z.string().trim().min(1, "House no. / street is required.").max(500).optional(),
}).superRefine(refineAddressParts);

export const studentRecordSchema = z.object({
  lrn: z.string().trim().regex(/^\d{12}$/, "Enter the student's 12-digit LRN."),
  firstName: z.string().trim().min(1, "First name is required.").max(100).regex(NAME_WITHOUT_NUMBERS, "Names cannot contain numbers."),
  middleName: z.string().trim().max(100).regex(NAME_WITHOUT_NUMBERS, "Names cannot contain numbers.").optional(),
  lastName: z.string().trim().min(1, "Last name is required.").max(100).regex(NAME_WITHOUT_NUMBERS, "Names cannot contain numbers."),
  suffix: suffixSchema.optional(),
  email: z.union([z.string().trim().email("Enter a valid email address.").max(191), z.literal("")]).optional(),
  contactNumber: phoneNumberSchema,
  address: z.string().trim().max(500).optional(),
  lastSchoolYearAttended: optionalLastSchoolYearSchema,
  enrollmentStatus: z.enum(["enrolled", "alumni", "transferred", "inactive"]).default("enrolled"),
  registrationStatus: z.enum(["pending", "approved", "declined"]).optional(),
  registrationNote: z.string().trim().max(2000).optional(),
});

export const certificateGenerateSchema = z.object({
  requestId: z.string().uuid(),
  certificateType: z.string().min(2).optional(),
});

// PDF content overrides for certificate preview/edit. Deliberately excludes
// school year / certificate number / type (blockchain hash inputs).
// Empty or whitespace-only strings clear the override (undefined = live value).
// registrarName / principalName are signatory names typed per certificate;
// clearing them prints no name above the signature line.
const overrideField = z
  .string()
  .transform((value) => (value.trim() === "" ? undefined : value.trim()))
  .optional();

const overridePersonName = z
  .string()
  .max(200, "Names must be 200 characters or fewer.")
  .regex(NAME_WITHOUT_NUMBERS, "Names cannot contain numbers.")
  .transform((value) => (value.trim() === "" ? undefined : value.trim()))
  .optional();

// Signatory names are capped at their column width (200) so an over-long paste
// is rejected as a clean validation error instead of a raw database error.
const overrideSignatoryName = z
  .string()
  .max(200, "Signatory names must be 200 characters or fewer.")
  .regex(NAME_WITHOUT_NUMBERS, "Names cannot contain numbers.")
  .transform((value) => (value.trim() === "" ? undefined : value.trim()))
  .optional();

export const certificateOverrideSchema = z.object({
  studentName: overridePersonName,
  gradeLevel: overrideField,
  strand: overrideField,
  section: overrideField,
  purpose: overrideField,
  registrarName: overrideSignatoryName,
  principalName: overrideSignatoryName,
  dateGenerated: z
    .preprocess(
      (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
      z.coerce.date().optional(),
    )
    .optional(),
});

export type CertificateOverrideValues = z.infer<typeof certificateOverrideSchema>;

export const userStatusUpdateSchema = z.object({
  status: z.enum(["active", "inactive"]),
});

export const userCreateSchema = z
  .object({
    email: z.string().trim().toLowerCase().email("Enter a valid email address.").max(191),
    firstName: z.string().trim().min(1, "First name is required.").max(100).regex(NAME_WITHOUT_NUMBERS, "Names cannot contain numbers."),
    lastName: z.string().trim().min(1, "Last name is required.").max(100).regex(NAME_WITHOUT_NUMBERS, "Names cannot contain numbers."),
    role: z.enum(["registrar", "student"]),
    lrn: z.string().trim().regex(/^\d{12}$/, "Enter a 12-digit LRN.").or(z.literal("")).optional(),
    studentStatus: z.enum(["student", "alumni"]).optional(),
    currentSchoolYear: z.string().trim().max(9, "Current school year must use the YYYY-YYYY format.").optional(),
    lastSchoolYearAttended: optionalLastSchoolYearSchema,
  })
  .superRefine((value, ctx) => {
    if (value.role === "student" && value.studentStatus !== "alumni" && !value.lrn) {
      ctx.addIssue({ code: "custom", path: ["lrn"], message: "LRN is required for student accounts." });
    }
    if (value.role === "student" && value.studentStatus !== "alumni") {
      if (!value.currentSchoolYear?.trim()) {
        ctx.addIssue({ code: "custom", path: ["currentSchoolYear"], message: "Enter the current school year." });
      } else if (!isAllowedCurrentSchoolYear(value.currentSchoolYear)) {
        ctx.addIssue({ code: "custom", path: ["currentSchoolYear"], message: currentSchoolYearError() });
      }
    }
    if (value.role === "student" && value.studentStatus === "alumni") {
      if (!value.lastSchoolYearAttended?.trim()) {
        ctx.addIssue({ code: "custom", path: ["lastSchoolYearAttended"], message: "Last school year attended is required." });
      } else if (!isValidSchoolYear(value.lastSchoolYearAttended)) {
        ctx.addIssue({ code: "custom", path: ["lastSchoolYearAttended"], message: SCHOOL_YEAR_FORMAT_ERROR });
      }
    }
  });

export const userAccountUpdateSchema = z
  .object({
    email: z.string().trim().toLowerCase().email("Enter a valid email address.").max(191),
    firstName: z.string().trim().min(1, "First name is required.").max(100).regex(NAME_WITHOUT_NUMBERS, "Names cannot contain numbers."),
    lastName: z.string().trim().min(1, "Last name is required.").max(100).regex(NAME_WITHOUT_NUMBERS, "Names cannot contain numbers."),
    lrn: z.string().trim().regex(/^\d{12}$/, "Enter a 12-digit LRN.").or(z.literal("")).optional(),
    studentStatus: z.enum(["student", "alumni", "transferee"]).optional(),
    currentSchoolYear: z.string().trim().max(9, "Current school year must use the YYYY-YYYY format.").optional(),
    lastSchoolYearAttended: optionalLastSchoolYearSchema,
  })
  .superRefine((value, ctx) => {
    if (!value.studentStatus) return;
    const lrn = value.lrn?.trim();
    if (value.studentStatus !== "alumni") {
      if (!lrn || !/^\d{12}$/.test(lrn)) {
        ctx.addIssue({ code: "custom", path: ["lrn"], message: "Enter the student's 12-digit LRN." });
      }
      if (!value.currentSchoolYear?.trim()) {
        ctx.addIssue({ code: "custom", path: ["currentSchoolYear"], message: "Enter the current school year." });
      } else if (!isAllowedCurrentSchoolYear(value.currentSchoolYear)) {
        ctx.addIssue({ code: "custom", path: ["currentSchoolYear"], message: currentSchoolYearError() });
      }
    } else {
      if (lrn && !/^\d{12}$/.test(lrn)) {
        ctx.addIssue({ code: "custom", path: ["lrn"], message: "Enter a 12-digit LRN or leave it blank." });
      }
      if (!value.lastSchoolYearAttended?.trim()) {
        ctx.addIssue({ code: "custom", path: ["lastSchoolYearAttended"], message: "Enter the last school year attended." });
      } else if (!isValidSchoolYear(value.lastSchoolYearAttended)) {
        ctx.addIssue({ code: "custom", path: ["lastSchoolYearAttended"], message: SCHOOL_YEAR_FORMAT_ERROR });
      }
    }
  });

export function refineLrnByStatus(
  values: { studentStatus?: string; lrn?: string },
  ctx: z.RefinementCtx,
): void {
  const lrn = values.lrn?.trim();
  if (values.studentStatus === "alumni") {
    if (lrn && !/^\d{12}$/.test(lrn)) {
      ctx.addIssue({ code: "custom", path: ["lrn"], message: "Enter your 12-digit LRN." });
    }
    return;
  }
  if (!lrn || !/^\d{12}$/.test(lrn)) {
    ctx.addIssue({ code: "custom", path: ["lrn"], message: "Enter your 12-digit LRN." });
  }
}

export const registrationDecisionSchema = z
  .object({
    decision: z.enum(["approved", "declined"]),
    note: z.string().trim().max(2000, "The note must be 2,000 characters or fewer.").default(""),
    lrn: z.string().trim().regex(/^\d{12}$/, "Enter the alumnus’s 12-digit LRN.").optional(),
  })
  .superRefine((value, ctx) => {
    if (value.decision === "declined" && value.note.length === 0) {
      ctx.addIssue({ code: "custom", message: "A reason is required to decline a registration." });
    }
  });

/**
 * Strong password shared by sign-up and password changes: 8-72 characters
 * with at least one uppercase letter, lowercase letter, number, and symbol.
 * The messages come from `PASSWORD_REQUIREMENTS` so the forms' checklists and
 * the server validation always agree.
 */
export const strongPasswordSchema = z
  .string()
  .superRefine((value, ctx) => {
    for (const requirement of PASSWORD_REQUIREMENTS) {
      if (!requirement.isMet(value)) {
        ctx.addIssue({ code: "custom", message: requirement.message });
      }
    }
  });

export const passwordChangeSchema = z.object({
  currentPassword: z.string().min(1, "Enter your current password.").max(72),
  newPassword: strongPasswordSchema,
});

const checkboxBoolean = z
  .union([z.boolean(), z.string()])
  .optional()
  .transform((value) => value === true || value === "true" || value === "on" || value === "1");

export const documentTypeMutationSchema = z.object({
  name: z.string().trim().min(2, "Document type name is required.").max(120, "Document type name must be 120 characters or less."),
  description: z.string().trim().max(500, "Description must be 500 characters or less.").optional().default(""),
  requirements: z.array(z.string()).optional().default([]),
  processingDays: z.coerce.number().int("Processing days must be a whole number.").min(0).max(365).default(3),
  fee: z.coerce.number().min(0, "Fee must be a positive number.").max(999999.99).default(0),
  isActive: checkboxBoolean,
});
