import { eq, sql } from "drizzle-orm";
import { PDFDocument, StandardFonts, rgb, type RGB } from "pdf-lib";
import { db, getDb } from "@/db";
import {
  documentRequests,
  documentTypes,
  notifications,
  requestStatusHistory,
  students,
  users,
  type RequestStatus,
  type UserRole,
} from "@/db/schema";
import { ensureCurrentDbUser, getCurrentProfile, getCurrentRole } from "@/lib/auth";
import { REQUEST_STATUSES, SLIP_DOWNLOAD_HINT, SLIP_DOWNLOAD_STATUS, SLIP_FEE_NOTE } from "@/lib/constants";
import { AppError, formatDocumentFee } from "@/lib/utils";
import { sendWorkflowEmail } from "@/lib/email";
import { composeGradeValue, generateTrackingNumber } from "@/lib/utils";
import { documentRequestSchema, updateRequestStatusSchema } from "@/lib/validators";
import { getDocumentRequestView } from "@/lib/services/live-data";
import type { DocumentRequestView } from "@/lib/types";
import { recordAuditedAction } from "./audit-log";
import { generateCertificate, hasCertificateForRequest, isForm137DocumentType } from "./certificates";
import { fanOutNewRequestNotification } from "./notifications";
import { getDocumentSignatoryTemplate } from "./document-signatory-template";
import {
  appUrl,
  BRAND_RED,
  DARK_TEXT,
  drawCenteredText,
  drawDocumentHeader,
  drawSignatureLine,
  drawSignatureName,
  drawWatermark,
  embedQrCode,
  embedSchoolLogo,
  MUTED_TEXT,
  PAGE_HEIGHT,
  PAGE_WIDTH,
  wrapText,
} from "./pdf-brand";

export type EligibilityReason = "no_record" | "no_lrn" | "no_school_year";

export interface RequestEligibility {
  eligible: boolean;
  reason: EligibilityReason | null;
}

function schoolYearForRequest(student: typeof students.$inferSelect) {
  // New registrations store a current student's year in currentSchoolYear;
  // older records may only have lastSchoolYearAttended populated.
  const schoolYear = student.studentType === "alumni"
    ? student.lastSchoolYearAttended
    : student.currentSchoolYear || student.lastSchoolYearAttended;
  return schoolYear?.trim() || null;
}

/**
 * Injectable effects for tests (same seam pattern as decideRegistration):
 * cookie-bound auth resolvers plus email/fan-out/audit side effects.
 */
export type CreateDocumentRequestEffects = {
  resolveProfile?: typeof getCurrentProfile;
  resolveUser?: typeof ensureCurrentDbUser;
  writeAudit?: typeof recordAuditedAction;
  sendEmail?: typeof sendWorkflowEmail;
  notifyRegistrars?: (trackingNumber: string, documentType: string) => Promise<unknown>;
};

/** Slip PDFs carry student PII (name, LRN, purpose): staff may read any slip,
 * everyone else only the slip of a request they made — and only once it is
 * `ready_for_pickup`, so a slip can never vouch for a document that is not
 * ready to claim. */
export function canAccessRequestSlip(
  request: { requestedByUserId: string | null; status: RequestStatus },
  viewer: { id: string; role: UserRole },
): boolean {
  if (viewer.role === "registrar" || viewer.role === "admin") return true;
  return (
    request.requestedByUserId !== null &&
    request.requestedByUserId === viewer.id &&
    request.status === SLIP_DOWNLOAD_STATUS
  );
}

export async function getRequestEligibility(
  user?: Awaited<ReturnType<typeof ensureCurrentDbUser>>
): Promise<RequestEligibility> {
  if (!db) {
    return { eligible: true, reason: null };
  }

  const resolvedUser = user ?? (await ensureCurrentDbUser());
  const role = resolvedUser?.role ?? (await getCurrentRole());

  if (role !== "student") {
    return { eligible: true, reason: null };
  }

  if (!resolvedUser) {
    return { eligible: false, reason: "no_record" };
  }

  const student = await db.query.students.findFirst({
    where: eq(students.userId, resolvedUser.id),
  });

  if (!student) {
    return { eligible: false, reason: "no_record" };
  }

  if ((!student.lrn || student.lrn.trim() === "") && student.studentType !== "alumni") {
    return { eligible: false, reason: "no_lrn" };
  }

  if (!schoolYearForRequest(student)) {
    return { eligible: false, reason: "no_school_year" };
  }

  return { eligible: true, reason: null };
}

export async function createDocumentRequest(input: unknown, effects: CreateDocumentRequestEffects = {}) {
  const values = documentRequestSchema.parse(input);
  const profile = await (effects.resolveProfile ?? getCurrentProfile)();
  const trackingNumber = generateTrackingNumber();

  let requestId = trackingNumber;
  let actorUserId: string | undefined;
  // Snapshot of the student's last school year attended: issued certificates
  // and audit hashes must never change if the student later edits their profile.
  let schoolYearNeeded: string | null = null;

  if (db) {
    const user = await (effects.resolveUser ?? ensureCurrentDbUser)();
    actorUserId = user?.id;
    const student = user
      ? await db.query.students.findFirst({
          where: eq(students.userId, user.id),
        })
      : undefined;

    const eligibility = await getRequestEligibility(user);
    if (!eligibility.eligible) {
      const message =
        eligibility.reason === "no_record"
          ? "We couldn't find a student record for your account. Set up your profile and add your LRN before submitting a document request."
          : eligibility.reason === "no_school_year"
            ? "Your student profile has no school year on file yet. Add it on your profile page before submitting a document request."
            : "Your student profile has no LRN yet. Add your Learner Reference Number on your profile page before submitting a document request.";
      throw new AppError(message, 403);
    }

    schoolYearNeeded = student ? schoolYearForRequest(student) : null;

    const [documentType] = await db
      .select()
      .from(documentTypes)
      .where(eq(documentTypes.name, values.documentType))
      .limit(1);
    if (documentType && !documentType.isActive) {
      throw new AppError("This document type is no longer available for requests.", 409);
    }

    const [request] = await db
      .insert(documentRequests)
      .values({
        trackingNumber,
        studentId: student?.id,
        requestedByUserId: user?.id,
        documentTypeId: documentType?.id,
        feeAtRequest: documentType?.fee ?? null,
        purpose: values.purpose,
        schoolYearNeeded,
        gradeLevelNeeded: values.gradeLevelNeeded,
        strandNeeded: values.strandNeeded,
        sectionNeeded: values.sectionNeeded,
        remarks: values.remarks,
        status: "pending",
      })
      .returning();

    requestId = request.id;

    await db.insert(requestStatusHistory).values({
      requestId: request.id,
      toStatus: "pending",
      actorUserId: user?.id,
      remarks: "Request submitted online.",
    });

    if (user?.id) {
      await db.insert(notifications).values({
        userId: user.id,
        type: "request",
        title: "Document request submitted",
        message: "Request · Pending",
        referenceType: "document_request",
        referenceId: trackingNumber,
      });
    }

    // Registrar fan-out: one 'request' copy per ACTIVE registrar (ruled
    // behavior — no admin copies).
    await (effects.notifyRegistrars ?? fanOutNewRequestNotification)(trackingNumber, values.documentType);

    await (effects.sendEmail ?? sendWorkflowEmail)({
      to: profile.email,
      studentName: `${profile.firstName} ${profile.lastName}`,
      trackingNumber,
      documentType: values.documentType,
      status: "pending",
      subject: `LANHS DRMS request submitted: ${trackingNumber}`,
      instruction: "Your document request was received and is now pending registrar review.",
    });
  }

  const audit = await (effects.writeAudit ?? recordAuditedAction)({
    referenceType: "document_request",
    referenceId: trackingNumber,
    action: "Document request submitted",
    actorRole: profile.role,
    actorUserId,
    entityType: "document_request",
    entityId: requestId,
    metadata: {
      documentType: values.documentType,
      status: "pending",
      schoolYearNeeded,
      gradeLevelNeeded: values.gradeLevelNeeded,
      strandNeeded: values.strandNeeded,
      sectionNeeded: values.sectionNeeded,
    },
    hashMetadata: {
      documentType: values.documentType,
      status: "pending",
      schoolYearNeeded,
      gradeLevelNeeded: values.gradeLevelNeeded,
      strandNeeded: values.strandNeeded,
    },
    onChain: false,
  });

  return {
    id: requestId,
    trackingNumber,
    status: "pending" as RequestStatus,
    ...audit,
  };
}

const STATUS_BADGE_COLORS: Record<string, RGB> = {
  pending: rgb(0.631, 0.384, 0.027),
  under_review: rgb(0.012, 0.412, 0.631),
  approved: rgb(0.016, 0.471, 0.341),
  rejected: rgb(0.725, 0.109, 0.109),
  processing: rgb(0.427, 0.157, 0.851),
  ready_for_pickup: rgb(0.059, 0.463, 0.431),
  claimed: rgb(0.2, 0.255, 0.333),
  cancelled: rgb(0.247, 0.247, 0.275),
};

/**
 * Clamp a wrapped slip text block to `maxLines` so long purpose/remarks text
 * can never push the panel content into the signature lines, the QR code, or
 * the footer. The last kept line gets an ellipsis when the block was cut.
 */
export function truncateSlipLines(lines: string[], maxLines: number): string[] {
  if (maxLines <= 0) return [];
  if (lines.length <= maxLines) return lines;
  const clamped = lines.slice(0, maxLines);
  clamped[maxLines - 1] = `${clamped[maxLines - 1]}…`;
  return clamped;
}

export async function renderRequestSlipPdf(request: DocumentRequestView) {
  const pdfDoc = await PDFDocument.create();
  const [regular, bold] = await Promise.all([
    pdfDoc.embedFont(StandardFonts.Helvetica),
    pdfDoc.embedFont(StandardFonts.HelveticaBold),
  ]);
  const logo = await embedSchoolLogo(pdfDoc);

  const page = pdfDoc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  drawDocumentHeader(page, logo, regular, bold);

  drawCenteredText(page, "Document Request Slip", 684, bold, 18, BRAND_RED);
  drawCenteredText(page, "Official receipt of document request", 666, regular, 9, MUTED_TEXT);

  const metaY = 644;
  const trackingLabel = "Tracking No.: ";
  page.drawText(trackingLabel, { x: 50, y: metaY, size: 9, font: regular, color: MUTED_TEXT });
  page.drawText(request.trackingNumber, {
    x: 50 + regular.widthOfTextAtSize(trackingLabel, 9),
    y: metaY,
    size: 10,
    font: bold,
    color: DARK_TEXT,
  });

  const requestedLabel = "Requested: ";
  const requestedLabelWidth = regular.widthOfTextAtSize(requestedLabel, 9);
  const requestedValueWidth = regular.widthOfTextAtSize(request.requestedAt, 9);
  const requestedX = 545 - requestedLabelWidth - requestedValueWidth;
  page.drawText(requestedLabel, { x: requestedX, y: metaY, size: 9, font: regular, color: MUTED_TEXT });
  page.drawText(request.requestedAt, {
    x: requestedX + requestedLabelWidth,
    y: metaY,
    size: 9,
    font: regular,
    color: DARK_TEXT,
  });


  const infoFields = [
    { x: 62, labelY: 614, valueY: 600, label: "Student Name", value: request.studentName, valueFont: bold },
    { x: 310, labelY: 614, valueY: 600, label: "LRN", value: request.lrn ?? "Not set", valueFont: regular },
    { x: 62, labelY: 578, valueY: 566, label: "Grade Level", value: composeGradeValue(request.gradeLevelNeeded, request.strandNeeded || request.sectionNeeded), valueFont: regular },
    { x: 310, labelY: 578, valueY: 566, label: "School Year Needed", value: request.schoolYearNeeded, valueFont: regular },
  ];
  for (const field of infoFields) {
    page.drawText(field.label, { x: field.x, y: field.labelY, size: 8, font: regular, color: MUTED_TEXT });
    page.drawText(field.value, { x: field.x, y: field.valueY, size: 10, font: field.valueFont, color: DARK_TEXT });
  }

  const panelTop = 548;
  const contentX = 62;
  const valueWidth = 470;
  const lineStep = 14;
  const noteStep = 12;
  const blockGap = 20;
  const MAX_SLIP_BLOCK_LINES = 5;
  const purposeLines = truncateSlipLines(wrapText(regular, 10, valueWidth, request.purpose ?? ""), MAX_SLIP_BLOCK_LINES);
  const remarksLines = truncateSlipLines(wrapText(regular, 10, valueWidth, request.remarks ?? ""), MAX_SLIP_BLOCK_LINES);
  const feeText = formatDocumentFee(request.fee);
  const feeNoteLines = request.fee > 0 ? wrapText(regular, 8, valueWidth, SLIP_FEE_NOTE) : [];

  const badgeLabel =
    REQUEST_STATUSES.find((status) => status.value === request.status)?.label ??
    request.status.replaceAll("_", " ");
  const badgeWidth = bold.widthOfTextAtSize(badgeLabel, 9) + 16;
  const badgeHeight = 16;
  const badgeX = 533 - badgeWidth;
  const badgeY = panelTop - 8 - badgeHeight;
  page.drawRectangle({
    x: badgeX,
    y: badgeY,
    width: badgeWidth,
    height: badgeHeight,
    color: STATUS_BADGE_COLORS[request.status] ?? MUTED_TEXT,
  });
  page.drawText(badgeLabel, { x: badgeX + 8, y: badgeY + 5, size: 9, font: bold, color: rgb(1, 1, 1) });
  const statusWord = "Status";
  page.drawText(statusWord, {
    x: badgeX - 8 - regular.widthOfTextAtSize(statusWord, 8),
    y: badgeY + 5,
    size: 8,
    font: regular,
    color: MUTED_TEXT,
  });

  let y = panelTop - 18;
  page.drawText("Document Type", { x: contentX, y, size: 8, font: regular, color: MUTED_TEXT });
  y -= lineStep;
  page.drawText(request.documentType, { x: contentX, y, size: 10, font: bold, color: DARK_TEXT });
  y -= blockGap;

  page.drawText("Document Fee", { x: contentX, y, size: 8, font: regular, color: MUTED_TEXT });
  page.drawText(feeText, { x: contentX, y: y - lineStep, size: 10, font: bold, color: DARK_TEXT });
  feeNoteLines.forEach((line, index) => {
    page.drawText(line, { x: contentX, y: y - lineStep - noteStep * (index + 1), size: 8, font: regular, color: MUTED_TEXT });
  });
  y -= lineStep + noteStep * feeNoteLines.length + blockGap;

  if (purposeLines.length > 0) {
    page.drawText("Purpose", { x: contentX, y, size: 8, font: regular, color: MUTED_TEXT });
    purposeLines.forEach((line, index) => {
      page.drawText(line, { x: contentX, y: y - lineStep * (index + 1), size: 10, font: regular, color: DARK_TEXT });
    });
    y -= lineStep * purposeLines.length + blockGap;
  }

  if (remarksLines.length > 0) {
    page.drawText("Remarks", { x: contentX, y, size: 8, font: regular, color: MUTED_TEXT });
    remarksLines.forEach((line, index) => {
      page.drawText(line, { x: contentX, y: y - lineStep * (index + 1), size: 10, font: regular, color: DARK_TEXT });
    });
  }

  const requestedByLabel = "Requested by";
  const registrarLabel = "Registrar";
  drawSignatureLine(
    page,
    50,
    250,
    requestedByLabel,
    50 + (200 - regular.widthOfTextAtSize(requestedByLabel, 9)) / 2,
    regular,
  );
  const { registrarName } = await getDocumentSignatoryTemplate();
  drawSignatureName(page, registrarName, 345, 545, 122, bold);
  drawSignatureLine(
    page,
    345,
    545,
    registrarLabel,
    345 + (200 - regular.widthOfTextAtSize(registrarLabel, 9)) / 2,
    regular,
  );

  const qrUrl = `${appUrl()}/student/requests/${request.id}`;
  const qrImage = await embedQrCode(pdfDoc, qrUrl);
  page.drawImage(qrImage, { x: 481, y: 22, width: 64, height: 64 });
  const qrCaption = "Scan to track request";
  page.drawText(qrCaption, {
    x: 50,
    y: 76,
    size: 8,
    font: bold,
    color: BRAND_RED,
  });

  page.drawText(
    "Generated by LANHS DRMS · This slip is system-generated and does not require a signature to be valid.",
    { x: 50, y: 60, size: 8, font: regular, color: MUTED_TEXT },
  );
  page.drawText(qrUrl, { x: 50, y: 44, size: 7, font: regular, color: MUTED_TEXT });
  page.drawText("This QR code opens the request status page.", {
    x: 50,
    y: 28,
    size: 8,
    font: regular,
    color: MUTED_TEXT,
  });

  drawWatermark(page, logo);

  return pdfDoc.save();
}

export async function generateRequestSlipPdf(requestId: string, viewer: { id: string; role: UserRole }) {
  const row = await getDb().query.documentRequests.findFirst({
    where: sql`${documentRequests.id}::text = ${requestId} OR ${documentRequests.trackingNumber} = ${requestId}`,
  });

  if (!row || !canAccessRequestSlip(row, viewer)) {
    // The owner is told *why* their slip is locked; everyone else gets the
    // same "not found" as a missing id so the endpoint is not an existence
    // oracle for request ids.
    if (row && row.requestedByUserId === viewer.id) {
      throw new AppError(SLIP_DOWNLOAD_HINT, 403);
    }
    throw new AppError("Document request not found.", 404);
  }

  const request = await getDocumentRequestView(requestId);
  if (!request) {
    throw new AppError("Document request not found.", 404);
  }

  return renderRequestSlipPdf(request);
}

export async function updateDocumentRequestStatus(requestId: string, input: unknown, actorRole: UserRole = "registrar") {
  const values = updateRequestStatusSchema.parse(input);
  const database = getDb();
  const current = await database.query.documentRequests.findFirst({
    where: eq(documentRequests.id, requestId),
    columns: { status: true },
  });
  if (!current) throw new AppError("Request not found.", 404);
  if (["processing", "ready_for_pickup", "claimed"].includes(values.status) &&
      !["approved", "processing", "ready_for_pickup", "claimed"].includes(current.status)) {
    throw new AppError("Invalid status transition.", 409);
  }
  let referenceId = requestId;
  let previousStatus: RequestStatus | undefined;
  let actorUserId: string | undefined;
  let generatedCertificateId: string | undefined;
  let emailTarget:
    | {
        to?: string | null;
        studentName: string;
        documentType: string;
        processingDays?: number;
      }
    | undefined;

  if (db) {
    const actor = await ensureCurrentDbUser();
    actorUserId = actor?.id;
    const [existing] = await db.select().from(documentRequests).where(eq(documentRequests.id, requestId)).limit(1);
    previousStatus = existing?.status;
    referenceId = existing?.trackingNumber ?? requestId;

    const documentType = existing?.documentTypeId
      ? await db.query.documentTypes.findFirst({
          where: eq(documentTypes.id, existing.documentTypeId),
        })
      : undefined;
    const requester = existing?.requestedByUserId
      ? await db.query.users.findFirst({
          where: eq(users.id, existing.requestedByUserId),
        }).catch(() => undefined)
      : undefined;
    const student = existing?.studentId
      ? await db.query.students.findFirst({
          where: eq(students.id, existing.studentId),
        })
      : undefined;

    emailTarget = {
      to: student?.email ?? requester?.email,
      studentName: student
        ? [student.firstName, student.middleName, student.lastName, student.suffix].filter(Boolean).join(" ")
        : requester
          ? `${requester.firstName} ${requester.lastName}`
          : "Student",
      documentType: documentType?.name ?? "School document",
      processingDays: documentType?.processingDays,
    };

    await db
      .update(documentRequests)
      .set({
        status: values.status,
        registrarRemarks: values.registrarRemarks ?? values.remarks,
        rejectionReason: values.rejectionReason,
        approvedBy: values.status === "approved" ? actor?.id : existing?.approvedBy,
        approvedAt: values.status === "approved" ? new Date() : existing?.approvedAt,
        rejectedBy: values.status === "rejected" ? actor?.id : existing?.rejectedBy,
        rejectedAt: values.status === "rejected" ? new Date() : existing?.rejectedAt,
        updatedAt: new Date(),
        readyForPickupAt: values.status === "ready_for_pickup" ? new Date() : existing?.readyForPickupAt,
        readyAt: values.status === "ready_for_pickup" ? new Date() : existing?.readyAt,
        claimedAt: values.status === "claimed" ? new Date() : existing?.claimedAt,
      })
      .where(eq(documentRequests.id, requestId));

    // Approving issues the certificate automatically (the old manual
    // "Generate certificate" button is gone). The check is idempotent on the
    // certificate itself, not on the previous status: re-approvals and
    // pre-deploy approved requests never mint duplicates and legacy rows get
    // their missing certificate. Form 137 is a DepEd hardcopy with no
    // template, so it never generates one and the approval is never rolled
    // back for it. If generation fails — e.g. the request has no linked
    // student record — the approval is rolled back so the request never
    // sits in "approved" without its certificate.
    if (
      values.status === "approved" &&
      !isForm137DocumentType(documentType?.name) &&
      !(await hasCertificateForRequest(requestId))
    ) {
      try {
        const certificate = await generateCertificate({ requestId });
        generatedCertificateId = certificate.id;
      } catch (error) {
        await db
          .update(documentRequests)
          .set({
            status: previousStatus ?? "pending",
            registrarRemarks: existing?.registrarRemarks ?? null,
            rejectionReason: existing?.rejectionReason ?? null,
            approvedBy: existing?.approvedBy ?? null,
            approvedAt: existing?.approvedAt ?? null,
            updatedAt: new Date(),
          })
          .where(eq(documentRequests.id, requestId));
        throw new AppError(
          `Approval was not saved: ${error instanceof Error ? error.message : "certificate generation failed."}`,
          422,
        );
      }
    }

    await db.insert(requestStatusHistory).values({
      requestId,
      fromStatus: previousStatus,
      toStatus: values.status,
      actorUserId: actor?.id,
      remarks: values.remarks,
    });

    if (existing?.requestedByUserId) {
      await db.insert(notifications).values({
        userId: existing.requestedByUserId,
        type: "request",
        title: "Document request status updated",
        message: `Request · ${values.status.replaceAll("_", " ").replace(/^./, (letter) => letter.toUpperCase())}`,
        referenceType: "document_request",
        referenceId,
      });
    }

    await sendWorkflowEmail({
      to: emailTarget.to,
      studentName: emailTarget.studentName,
      trackingNumber: referenceId,
      documentType: emailTarget.documentType,
      status: values.status,
      subject: `LANHS DRMS request update: ${referenceId}`,
      instruction:
        values.status === "approved"
          ? emailTarget.processingDays === undefined
            ? "Your request has been approved. Please allow the configured processing time for your requested document to be prepared. We will email you when it is ready for pickup."
            : emailTarget.processingDays === 0
              ? "Your request has been approved. This document type has no processing delay. We will email you when it is ready for pickup."
              : `Your request has been approved. Please allow up to ${emailTarget.processingDays} processing ${emailTarget.processingDays === 1 ? "day" : "days"} for your requested document to be prepared. We will email you when it is ready for pickup.`
          : values.status === "ready_for_pickup"
          ? "Your document is ready for pickup at the registrar office. Please bring a valid ID. If you do not have a valid ID, download your request slip from the portal and bring it for confirmation."
          : values.status === "claimed"
            ? "Your document has been marked as claimed. Thank you for using LANHS DRMS."
            : values.status === "rejected"
              ? `Your request was rejected. Reason: ${values.rejectionReason ?? "Please contact the registrar."}`
              : "Please log in to LANHS DRMS to view full request details.",
    });
  }

  const action =
    values.status === "approved"
      ? "Request approved"
      : values.status === "rejected"
        ? "Request rejected"
        : values.status === "claimed"
          ? "Document claimed"
          : "Request status updated";

  const audit = await recordAuditedAction({
    referenceType: "document_request",
    referenceId,
    action,
    actorRole,
    actorUserId,
    entityType: "document_request",
    entityId: requestId,
    metadata: {
      fromStatus: previousStatus,
      toStatus: values.status,
      remarks: values.remarks,
    },
    hashMetadata: {
      fromStatus: previousStatus,
      toStatus: values.status,
    },
    onChain: values.status === "approved",
  });

  return {
    id: requestId,
    trackingNumber: referenceId,
    status: values.status,
    certificateId: generatedCertificateId,
    ...audit,
  };
}
