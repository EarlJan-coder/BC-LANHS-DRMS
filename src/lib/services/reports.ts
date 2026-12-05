import { and, desc, eq, gte, lte } from "drizzle-orm";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import type { PDFFont, PDFImage, PDFPage } from "pdf-lib";
import { getDb } from "@/db";
import type { AuditTrailView } from "@/lib/types";
import { listAuditTrailViews } from "@/lib/services/live-data";
import {
  certificates,
  documentRequests,
  documentTypes,
  requestStatusEnum,
  students,
  type RequestStatus,
} from "@/db/schema";
import { GRADE_LEVELS, SCHOOL_ADDRESS, SCHOOL_NAME } from "@/lib/constants";
import {
  BRAND_RED,
  DARK_TEXT,
  MUTED_TEXT,
  PAGE_HEIGHT,
  PAGE_WIDTH,
  drawCenteredText,
  drawDocumentHeader,
  drawSignatureLine,
  drawWatermark,
  embedSchoolLogo,
  appUrl,
  wrapText,
} from "@/lib/services/pdf-brand";
import { drawTable, type TableColumn } from "@/lib/services/pdf-table";
import { formatDate, formatDateTime, statusLabel } from "@/lib/utils";
import { paginateRows, PAGE_SIZE } from "@/lib/pagination";

export const REPORT_KEYS = [
  "request-summary",
  "claimed-documents",
  "generated-certificates",
  "student-records",
] as const;

export type ReportKey = (typeof REPORT_KEYS)[number];

export type ReportRange = {
  from?: Date;
  to?: Date;
  fromLabel?: string;
  toLabel?: string;
};

/** Row filters shared by the on-screen tables and every exported PDF.
 *
 * - `documentType` matches `documentTypes.name` on request reports and
 *   `certificates.certificateType` on generated certificates.
 * - `status` is a document request status; it only applies to the request-based
 *   reports (student records use the separate student status enum and are
 *   intentionally left unfiltered). */
export type ReportFilters = {
  documentType?: string;
  status?: RequestStatus;
  gradeLevel?: string;
};

export type ReportData = {
  key: ReportKey;
  title: string;
  helper: string;
  reportTitle: string;
  periodNoun: string;
  periodLabel: string;
  total: number;
  columns: TableColumn[];
  rows: string[][];
  page?: number;
  pageSize?: number;
};

const REPORT_META: Record<
  ReportKey,
  { title: string; helper: string; reportTitle: string; periodNoun: string }
> = {
  "request-summary": {
    title: "Request summary",
    helper: "Total document requests",
    reportTitle: "Request Summary Report",
    periodNoun: "document requests",
  },
  "claimed-documents": {
    title: "Claimed documents",
    helper: "Completed registrar releases",
    reportTitle: "Claimed Documents Report",
    periodNoun: "claimed documents",
  },
  "generated-certificates": {
    title: "Generated certificates",
    helper: "School document PDFs",
    reportTitle: "Generated Certificates Report",
    periodNoun: "generated certificates",
  },
  "student-records": {
    title: "Student records",
    helper: "Students and alumni in database",
    reportTitle: "Student Records Report",
    periodNoun: "student records",
  },
};

export function isReportKey(value: string): value is ReportKey {
  return (REPORT_KEYS as readonly string[]).includes(value);
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function parseDay(value: string | undefined, edge: "start" | "end"): { date: Date; label: string } | undefined {
  if (!value || !DATE_RE.test(value)) {
    return undefined;
  }
  const date = new Date(edge === "start" ? `${value}T00:00:00.000Z` : `${value}T23:59:59.999Z`);
  if (Number.isNaN(date.getTime())) {
    return undefined;
  }
  return { date, label: value };
}

/** Parses `?from=YYYY-MM-DD&to=YYYY-MM-DD` into an inclusive UTC-day range.
 * Invalid dates are ignored; a reversed range is swapped so it stays usable. */
export function parseReportRange(from?: string, to?: string): ReportRange {
  let start = parseDay(from, "start");
  let end = parseDay(to, "end");

  if (start && end && start.date.getTime() > end.date.getTime()) {
    [start, end] = [parseDay(to, "start"), parseDay(from, "end")];
  }

  return {
    from: start?.date,
    to: end?.date,
    fromLabel: start?.label,
    toLabel: end?.label,
  };
}

/** Formats an ISO day (`YYYY-MM-DD`) for display, e.g. "November 01 2026".
 * Unparseable values pass through untouched. */
export function formatReportDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? value : formatDate(date);
}

/** Formats a timestamp for display using the system date and time style. */
export function formatReportDateTime(value: Date) {
  return formatDateTime(value);
}

export function formatPeriodLabel(range: ReportRange) {
  if (range.fromLabel && range.toLabel) {
    return `${formatReportDate(range.fromLabel)} to ${formatReportDate(range.toLabel)}`;
  }
  if (range.fromLabel) {
    return `From ${formatReportDate(range.fromLabel)}`;
  }
  if (range.toLabel) {
    return `Up to ${formatReportDate(range.toLabel)}`;
  }
  return "All time";
}

/** Parses `?documentType=&status=` into row filters. Blank values and
 * unknown statuses are ignored so a stale link never breaks the page. */
export function parseReportFilters(documentType?: string, status?: string, gradeLevel?: string): ReportFilters {
  const trimmedType = documentType?.trim();
  const trimmedStatus = status?.trim();
  const trimmedGrade = gradeLevel?.trim();
  const isRequestStatus =
    !!trimmedStatus &&
    (requestStatusEnum.enumValues as readonly string[]).includes(trimmedStatus);

  return {
    documentType: trimmedType || undefined,
    status: isRequestStatus ? (trimmedStatus as RequestStatus) : undefined,
    gradeLevel: trimmedGrade && GRADE_LEVELS.includes(trimmedGrade) ? trimmedGrade : undefined,
  };
}

function personName(row: {
  studentFirstName?: string | null;
  studentMiddleName?: string | null;
  studentLastName?: string | null;
  studentSuffix?: string | null;
}) {
  const name = [row.studentFirstName, row.studentMiddleName, row.studentLastName, row.studentSuffix]
    .filter(Boolean)
    .join(" ");
  return name || "\u2014";
}

function humanStatus(status: string) {
  return status
    .split("_")
    .map((part) => (part ? part[0].toUpperCase() + part.slice(1) : part))
    .join(" ");
}

function rangeFilters(column: Parameters<typeof gte>[0], range: ReportRange) {
  const conditions = [];
  if (range.from) {
    conditions.push(gte(column, range.from));
  }
  if (range.to) {
    conditions.push(lte(column, range.to));
  }
  return conditions;
}

export async function getReportData(
  key: ReportKey,
  range: ReportRange,
  filters: ReportFilters = {},
): Promise<ReportData> {
  const db = getDb();
  const meta = REPORT_META[key];
  const periodLabel = formatPeriodLabel(range);

  let columns: TableColumn[] = [];
  let rows: string[][] = [];

  if (key === "request-summary") {
    columns = [
      { header: "Tracking No.", width: 112 },
      { header: "Document Type", width: 104 },
      { header: "Student", width: 120 },
      { header: "Grade", width: 42 },
      { header: "Status", width: 83 },
      { header: "Requested", width: 76, align: "right" },
    ];
    const conditions = rangeFilters(documentRequests.createdAt, range);
    if (filters.documentType) conditions.push(eq(documentTypes.name, filters.documentType));
    if (filters.status) conditions.push(eq(documentRequests.status, filters.status));
    if (filters.gradeLevel) conditions.push(eq(documentRequests.gradeLevelNeeded, filters.gradeLevel));
    const records = await db
      .select({
        trackingNumber: documentRequests.trackingNumber,
        documentTypeName: documentTypes.name,
        studentFirstName: students.firstName,
        studentMiddleName: students.middleName,
        studentLastName: students.lastName,
        studentSuffix: students.suffix,
        gradeLevelNeeded: documentRequests.gradeLevelNeeded,
        status: documentRequests.status,
        requestedAt: documentRequests.createdAt,
      })
      .from(documentRequests)
      .leftJoin(students, eq(documentRequests.studentId, students.id))
      .leftJoin(documentTypes, eq(documentRequests.documentTypeId, documentTypes.id))
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(desc(documentRequests.createdAt));

    rows = records.map((row) => [
      row.trackingNumber,
      row.documentTypeName ?? "\u2014",
      personName(row),
      row.gradeLevelNeeded ?? "—",
      statusLabel(row.status),
      formatReportDate(row.requestedAt.toISOString().slice(0, 10)),
    ]);
  } else if (key === "claimed-documents") {
    columns = [
      { header: "Tracking No.", width: 130 },
      { header: "Document Type", width: 130 },
      { header: "Student", width: 155 },
      { header: "Claimed", width: 80, align: "right" },
    ];
    const conditions = [eq(documentRequests.status, "claimed"), ...rangeFilters(documentRequests.claimedAt, range)];
    if (filters.documentType) conditions.push(eq(documentTypes.name, filters.documentType));
    if (filters.status) conditions.push(eq(documentRequests.status, filters.status));
    if (filters.gradeLevel) conditions.push(eq(documentRequests.gradeLevelNeeded, filters.gradeLevel));
    const records = await db
      .select({
        trackingNumber: documentRequests.trackingNumber,
        documentTypeName: documentTypes.name,
        studentFirstName: students.firstName,
        studentMiddleName: students.middleName,
        studentLastName: students.lastName,
        studentSuffix: students.suffix,
        claimedAt: documentRequests.claimedAt,
      })
      .from(documentRequests)
      .leftJoin(students, eq(documentRequests.studentId, students.id))
      .leftJoin(documentTypes, eq(documentRequests.documentTypeId, documentTypes.id))
      .where(and(...conditions))
      .orderBy(desc(documentRequests.claimedAt));

    rows = records.map((row) => [
      row.trackingNumber,
      row.documentTypeName ?? "\u2014",
      personName(row),
      row.claimedAt ? formatReportDate(row.claimedAt.toISOString().slice(0, 10)) : "Not set",
    ]);
  } else if (key === "generated-certificates") {
    columns = [
      { header: "Certificate No.", width: 140 },
      { header: "Type", width: 130 },
      { header: "Student", width: 145 },
      { header: "Generated", width: 80, align: "right" },
    ];
    const conditions = rangeFilters(certificates.generatedAt, range);
    if (filters.documentType) conditions.push(eq(certificates.certificateType, filters.documentType));
    if (filters.gradeLevel) conditions.push(eq(documentRequests.gradeLevelNeeded, filters.gradeLevel));
    const records = await db
      .select({
        certificateNumber: certificates.certificateNumber,
        certificateType: certificates.certificateType,
        studentFirstName: students.firstName,
        studentMiddleName: students.middleName,
        studentLastName: students.lastName,
        studentSuffix: students.suffix,
        generatedAt: certificates.generatedAt,
        gradeLevelNeeded: documentRequests.gradeLevelNeeded,
      })
      .from(certificates)
      .leftJoin(students, eq(certificates.studentId, students.id))
      .leftJoin(documentRequests, eq(certificates.requestId, documentRequests.id))
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(desc(certificates.generatedAt));

    rows = records.map((row) => [
      row.certificateNumber,
      row.certificateType,
      personName(row),
      formatReportDate(row.generatedAt.toISOString().slice(0, 10)),
    ]);
  } else {
    columns = [
      { header: "LRN", width: 140 },
      { header: "Student", width: 180 },
      { header: "Status", width: 100 },
      { header: "Added", width: 80, align: "right" },
    ];
    const conditions = rangeFilters(students.createdAt, range);
    const records = await db
      .select({
        lrn: students.lrn,
        studentFirstName: students.firstName,
        studentMiddleName: students.middleName,
        studentLastName: students.lastName,
        studentSuffix: students.suffix,
        status: students.status,
        createdAt: students.createdAt,
      })
      .from(students)
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(desc(students.createdAt));

    rows = records.map((row) => [
      row.lrn ?? "Not set",
      personName(row),
      humanStatus(row.status),
      formatReportDate(row.createdAt.toISOString().slice(0, 10)),
    ]);
  }

  return {
    key,
    title: meta.title,
    helper: meta.helper,
    reportTitle: meta.reportTitle,
    periodNoun: meta.periodNoun,
    periodLabel,
    total: rows.length,
    columns,
    rows,
  };
}

export async function listReports(
  range: ReportRange,
  pages: Partial<Record<ReportKey, number>> = {},
  filters: ReportFilters = {},
): Promise<ReportData[]> {
  const reports = await Promise.all(REPORT_KEYS.map((key) => getReportData(key, range, filters)));
  return reports.map((report) => {
    const paged = paginateRows(report.rows, pages[report.key] ?? 1, PAGE_SIZE);
    return { ...report, rows: paged.rows, page: paged.page, pageSize: paged.pageSize };
  });
}

// PDF layout constants (A4 to match the documents interface).
const PAGE1_TABLE_TOP = 548;
const CONT_HEADER_RULE_Y = 792;
const CONT_TABLE_TOP = 772;
const TABLE_BOTTOM = 150;
const CONTENT_LEFT = 50;

const REPORT_PAGE_WIDTH = PAGE_HEIGHT;
const REPORT_PAGE_HEIGHT = PAGE_WIDTH;
const REPORT_MARGIN = 36;
const REPORT_CONTENT_WIDTH = REPORT_PAGE_WIDTH - REPORT_MARGIN * 2;
const REPORT_ACCENT = rgb(0.29, 0.34, 0.39);
const REPORT_HEADER_BACKGROUND = rgb(0.94, 0.95, 0.955);
const REPORT_BORDER = rgb(0.87, 0.89, 0.9);
const REPORT_TABLE_BOTTOM = 136;
const REPORT_TABLE_TOP = 350;
const REPORT_CONTINUATION_TOP = 526;

async function embedDepedSeal(pdf: PDFDocument) {
  try {
    return await pdf.embedPng(await readFile(join(process.cwd(), "public", "pdf-assets", "deped-seal.png")));
  } catch {
    return null;
  }
}

function drawReportCenteredText(
  page: PDFPage,
  text: string,
  y: number,
  font: PDFFont,
  size: number,
  color = DARK_TEXT,
) {
  const width = font.widthOfTextAtSize(text, size);
  page.drawText(text, {
    x: Math.max(REPORT_MARGIN, (REPORT_PAGE_WIDTH - width) / 2),
    y,
    size,
    font,
    color,
  });
}

function drawReportHeader(
  page: PDFPage,
  schoolLogo: PDFImage | null,
  depedSeal: PDFImage | null,
  regular: PDFFont,
  bold: PDFFont,
  continuationTitle?: string,
) {
  const logoSize = continuationTitle ? 36 : 52;
  const logoY = REPORT_PAGE_HEIGHT - logoSize - (continuationTitle ? 8 : 12);
  const logoCenterOffset = continuationTitle ? 140 : 154;
  const schoolX = REPORT_PAGE_WIDTH / 2 - logoCenterOffset - logoSize / 2;
  const depedX = REPORT_PAGE_WIDTH / 2 + logoCenterOffset - logoSize / 2;

  if (schoolLogo) page.drawImage(schoolLogo, { x: schoolX, y: logoY, width: logoSize, height: logoSize });
  if (depedSeal) page.drawImage(depedSeal, { x: depedX, y: logoY, width: logoSize, height: logoSize });

  if (continuationTitle) {
    drawReportCenteredText(page, SCHOOL_NAME, REPORT_PAGE_HEIGHT - 19, bold, 10, REPORT_ACCENT);
    drawReportCenteredText(page, continuationTitle, REPORT_PAGE_HEIGHT - 35, regular, 9, DARK_TEXT);
    page.drawLine({
      start: { x: REPORT_MARGIN, y: REPORT_PAGE_HEIGHT - 50 },
      end: { x: REPORT_PAGE_WIDTH - REPORT_MARGIN, y: REPORT_PAGE_HEIGHT - 50 },
      thickness: 1.1,
      color: REPORT_ACCENT,
    });
    return;
  }

  drawReportCenteredText(page, "Republic of the Philippines", REPORT_PAGE_HEIGHT - 27, regular, 9, MUTED_TEXT);
  drawReportCenteredText(page, "Department of Education", REPORT_PAGE_HEIGHT - 42, bold, 10, DARK_TEXT);
  drawReportCenteredText(page, SCHOOL_NAME, REPORT_PAGE_HEIGHT - 60, bold, 14, REPORT_ACCENT);
  drawReportCenteredText(page, SCHOOL_ADDRESS, REPORT_PAGE_HEIGHT - 75, regular, 8, MUTED_TEXT);
  page.drawLine({
    start: { x: REPORT_MARGIN, y: REPORT_PAGE_HEIGHT - 88 },
    end: { x: REPORT_PAGE_WIDTH - REPORT_MARGIN, y: REPORT_PAGE_HEIGHT - 88 },
    thickness: 1.2,
    color: REPORT_ACCENT,
  });
}

function drawReportContinuationHeader(
  page: PDFPage,
  schoolLogo: PDFImage | null,
  depedSeal: PDFImage | null,
  regular: PDFFont,
  bold: PDFFont,
  title: string,
) {
  drawReportHeader(page, schoolLogo, depedSeal, regular, bold, title);
}

function drawReportWatermark(page: PDFPage, logo: PDFImage | null) {
  if (!logo) return;
  const size = 210;
  page.drawImage(logo, {
    x: (REPORT_PAGE_WIDTH - size) / 2,
    y: (REPORT_PAGE_HEIGHT - size) / 2 - 10,
    width: size,
    height: size,
    opacity: 0.02,
  });
}

function drawReportSignature(page: PDFPage, y: number, regular: PDFFont) {
  const signatures = [
    { startX: REPORT_MARGIN + 30, endX: REPORT_MARGIN + 190, label: "Prepared by" },
    { startX: REPORT_PAGE_WIDTH - REPORT_MARGIN - 190, endX: REPORT_PAGE_WIDTH - REPORT_MARGIN - 30, label: "Registrar" },
  ];
  for (const signature of signatures) {
    page.drawLine({
      start: { x: signature.startX, y },
      end: { x: signature.endX, y },
      thickness: 0.8,
      color: DARK_TEXT,
    });
    const labelWidth = regular.widthOfTextAtSize(signature.label, 9);
    page.drawText(signature.label, {
      x: signature.startX + (signature.endX - signature.startX - labelWidth) / 2,
      y: y - 13,
      size: 9,
      font: regular,
      color: MUTED_TEXT,
    });
  }
}

function fitReportColumns(columns: TableColumn[]) {
  const naturalWidth = columns.reduce((sum, column) => sum + column.width, 0);
  const scale = REPORT_CONTENT_WIDTH / naturalWidth;
  return columns.map((column, index) => ({
    ...column,
    width:
      index === columns.length - 1
        ? REPORT_CONTENT_WIDTH - columns.slice(0, -1).reduce((sum, item) => sum + item.width * scale, 0)
        : column.width * scale,
  }));
}

function drawContinuationHeader(page: PDFPage, bold: PDFFont, title: string) {
  page.drawText(SCHOOL_NAME, { x: CONTENT_LEFT, y: 806, size: 11, font: bold, color: BRAND_RED });
  const titleWidth = bold.widthOfTextAtSize(title, 9);
  page.drawText(title, { x: 545 - titleWidth, y: 806, size: 9, font: bold, color: DARK_TEXT });
  page.drawLine({
    start: { x: CONTENT_LEFT, y: CONT_HEADER_RULE_Y },
    end: { x: 545, y: CONT_HEADER_RULE_Y },
    thickness: 1.2,
    color: BRAND_RED,
  });
}

export async function renderReportPdf(
  key: ReportKey,
  range: ReportRange,
  filters: ReportFilters = {},
): Promise<Uint8Array> {
  const data = await getReportData(key, range, filters);
  const pdfDoc = await PDFDocument.create();
  const [regular, bold] = await Promise.all([
    pdfDoc.embedFont(StandardFonts.Helvetica),
    pdfDoc.embedFont(StandardFonts.HelveticaBold),
  ]);
  const logo = await embedSchoolLogo(pdfDoc);
  const depedSeal = await embedDepedSeal(pdfDoc);

  const page = pdfDoc.addPage([REPORT_PAGE_WIDTH, REPORT_PAGE_HEIGHT]);

  drawReportHeader(page, logo, depedSeal, regular, bold);
  drawReportCenteredText(page, data.reportTitle, 478, bold, 18, REPORT_ACCENT);
  drawReportCenteredText(page, `${SCHOOL_NAME} · Registrar`, 462, regular, 9, MUTED_TEXT);

  const metaY = 442;
  page.drawText(`Coverage period: ${data.periodLabel}`, {
    x: REPORT_MARGIN,
    y: metaY,
    size: 9,
    font: regular,
    color: MUTED_TEXT,
  });
  const generatedLabel = `Generated: ${formatReportDateTime(new Date())}`;
  page.drawText(generatedLabel, {
    x: REPORT_PAGE_WIDTH - REPORT_MARGIN - regular.widthOfTextAtSize(generatedLabel, 9),
    y: metaY,
    size: 9,
    font: regular,
    color: MUTED_TEXT,
  });

  // Summary box.
  const boxTop = 425;
  const boxHeight = 50;
  page.drawRectangle({
    x: REPORT_MARGIN,
    y: boxTop - boxHeight,
    width: REPORT_CONTENT_WIDTH,
    height: boxHeight,
    color: rgb(0.965, 0.97, 0.972),
  });
  const countLabel = "TOTAL RECORDS IN PERIOD";
  page.drawText(countLabel, {
    x: REPORT_MARGIN + 14,
    y: boxTop - 18,
    size: 8,
    font: regular,
    color: MUTED_TEXT,
  });
  page.drawText(String(data.total), {
    x: REPORT_MARGIN + 14,
    y: boxTop - 42,
    size: 23,
    font: bold,
    color: REPORT_ACCENT,
  });
  const headingX = REPORT_MARGIN + 178;
  page.drawText(data.helper, { x: headingX, y: boxTop - 23, size: 11, font: bold, color: DARK_TEXT });
  page.drawText(data.periodNoun.charAt(0).toUpperCase() + data.periodNoun.slice(1), {
    x: headingX,
    y: boxTop - 39,
    size: 9,
    font: regular,
    color: MUTED_TEXT,
  });

  const reportColumns = fitReportColumns(data.columns);
  const result = drawTable({
    currentPage: page,
    x: REPORT_MARGIN,
    top: REPORT_TABLE_TOP,
    bottom: REPORT_TABLE_BOTTOM,
    columns: reportColumns,
    rows: data.rows,
    regular,
    bold,
    theme: {
      headerBackground: REPORT_HEADER_BACKGROUND,
      headerText: REPORT_ACCENT,
      headerRule: REPORT_ACCENT,
      border: REPORT_BORDER,
      altRowBackground: rgb(0.975, 0.978, 0.98),
    },
    onNewPage: () => {
      const next = pdfDoc.addPage([REPORT_PAGE_WIDTH, REPORT_PAGE_HEIGHT]);
      drawReportContinuationHeader(next, logo, depedSeal, regular, bold, data.reportTitle);
      return { page: next, top: REPORT_CONTINUATION_TOP };
    },
    emptyLabel: "No records for the selected period.",
  });

  // Keep the signature lines low so a signer has room above each line.
  const lastPage = result.page;
  drawReportSignature(lastPage, 110, regular);

  // Footer + subtle school watermark on every page.
  const pages = pdfDoc.getPages();
  const footerNote = `Generated by LANHS DRMS \u00b7 ${data.reportTitle}`;
  for (let index = 0; index < pages.length; index += 1) {
    const current = pages[index];
    drawReportWatermark(current, logo);
    current.drawText(footerNote, {
      x: REPORT_MARGIN,
      y: 62,
      size: 8,
      font: regular,
      color: MUTED_TEXT,
    });
    current.drawText(`Coverage period: ${data.periodLabel}`, {
      x: REPORT_MARGIN,
      y: 46,
      size: 8,
      font: regular,
      color: MUTED_TEXT,
    });
    const pageLabel = `Page ${index + 1} of ${pages.length}`;
    current.drawText(pageLabel, {
      x: REPORT_PAGE_WIDTH - REPORT_MARGIN - bold.widthOfTextAtSize(pageLabel, 8),
      y: 46,
      size: 8,
      font: bold,
      color: MUTED_TEXT,
    });
    current.drawText(appUrl(), {
      x: REPORT_MARGIN,
      y: 32,
      size: 7,
      font: regular,
      color: MUTED_TEXT,
    });
  }

  return pdfDoc.save();
}

/** Renders every report under the same period + filters and merges the pages
 * into a single branded PDF — one section per report, in `REPORT_KEYS` order,
 * each keeping its own title block, summary box, and signature lines. */
export async function renderAllReportsPdf(
  range: ReportRange,
  filters: ReportFilters = {},
): Promise<Uint8Array> {
  const combined = await PDFDocument.create();

  for (const key of REPORT_KEYS) {
    const sectionBytes = await renderReportPdf(key, range, filters);
    const section = await PDFDocument.load(sectionBytes);
    const pages = await combined.copyPages(section, section.getPageIndices());
    for (const page of pages) combined.addPage(page);
  }

  return combined.save();
}

/** Renders the complete blockchain audit trail in the branded report layout.
 * Full record and transaction hashes are included in a proof-details appendix
 * so the table remains readable without losing verification data. */
export async function renderAuditTrailPdf(): Promise<Uint8Array> {
  const audits = await listAuditTrailViews({ all: true });
  const pdfDoc = await PDFDocument.create();
  const [regular, bold] = await Promise.all([
    pdfDoc.embedFont(StandardFonts.Helvetica),
    pdfDoc.embedFont(StandardFonts.HelveticaBold),
  ]);
  const logo = await embedSchoolLogo(pdfDoc);
  const reportTitle = "Blockchain Audit Trail Report";
  const periodLabel = "All time";
  const page = pdfDoc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);

  drawDocumentHeader(page, logo, regular, bold);
  drawCenteredText(page, reportTitle, 684, bold, 18, BRAND_RED);
  drawCenteredText(page, `${SCHOOL_NAME} · Administration`, 666, regular, 9, MUTED_TEXT);

  const metaY = 646;
  page.drawText(`Coverage period: ${periodLabel}`, {
    x: CONTENT_LEFT,
    y: metaY,
    size: 9,
    font: regular,
    color: MUTED_TEXT,
  });
  const generatedLabel = `Generated: ${formatReportDateTime(new Date())}`;
  page.drawText(generatedLabel, {
    x: 545 - regular.widthOfTextAtSize(generatedLabel, 9),
    y: metaY,
    size: 9,
    font: regular,
    color: MUTED_TEXT,
  });

  const boxTop = 630;
  const boxHeight = 66;
  page.drawRectangle({
    x: CONTENT_LEFT,
    y: boxTop - boxHeight,
    width: 495,
    height: boxHeight,
    color: rgb(1, 1, 1),
    borderColor: BRAND_RED,
    borderWidth: 0.8,
  });
  page.drawText("TOTAL AUDIT RECORDS", { x: 64, y: boxTop - 22, size: 8, font: regular, color: MUTED_TEXT });
  page.drawText(String(audits.length), { x: 64, y: boxTop - 54, size: 26, font: bold, color: BRAND_RED });
  const helperX = 64 + regular.widthOfTextAtSize("TOTAL AUDIT RECORDS", 8) + 24;
  page.drawText("Blockchain trail events", { x: helperX, y: boxTop - 30, size: 11, font: bold, color: DARK_TEXT });
  page.drawText("Includes full proof hashes in the appendix", { x: helperX, y: boxTop - 48, size: 9, font: regular, color: MUTED_TEXT });

  const tableColumns: TableColumn[] = [
    { header: "Created", width: 95 },
    { header: "Reference", width: 110 },
    { header: "Action", width: 105 },
    { header: "Role", width: 65 },
    { header: "Status", width: 120 },
  ];
  const tableRows = audits.map((audit) => [
    audit.createdAt,
    audit.referenceId,
    audit.action,
    audit.actorRole,
    humanStatus(audit.status),
  ]);
  drawTable({
    currentPage: page,
    x: CONTENT_LEFT,
    top: PAGE1_TABLE_TOP,
    bottom: TABLE_BOTTOM,
    columns: tableColumns,
    rows: tableRows,
    regular,
    bold,
    onNewPage: () => {
      const next = pdfDoc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
      drawContinuationHeader(next, bold, reportTitle);
      return { page: next, top: CONT_TABLE_TOP };
    },
    emptyLabel: "No blockchain audit records found.",
  });

  if (audits.length > 0) {
    let detailPage = pdfDoc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    drawContinuationHeader(detailPage, bold, `${reportTitle} · Proof Details`);
    let y = CONT_TABLE_TOP - 18;

    const addDetailPage = () => {
      detailPage = pdfDoc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
      drawContinuationHeader(detailPage, bold, `${reportTitle} · Proof Details`);
      y = CONT_TABLE_TOP - 18;
    };

    for (let index = 0; index < audits.length; index += 1) {
      const audit = audits[index] as AuditTrailView;
      const lines = [
        { text: `${index + 1}. ${audit.action} · ${audit.referenceId}`, font: bold, size: 9, color: DARK_TEXT },
        { text: `Created: ${audit.createdAt} · Role: ${audit.actorRole} · Status: ${humanStatus(audit.status)}`, font: regular, size: 8, color: MUTED_TEXT },
        { text: `Record hash: ${audit.hash}`, font: regular, size: 7.5, color: DARK_TEXT },
        { text: `Transaction hash: ${audit.transactionHash}`, font: regular, size: 7.5, color: DARK_TEXT },
      ];
      const wrapped = lines.flatMap((line) => wrapText(line.font, line.size, 495 - 16, line.text).map((text) => ({ ...line, text })));
      const blockHeight = wrapped.length * 11 + 9;
      if (y - blockHeight < TABLE_BOTTOM) addDetailPage();

      for (const line of wrapped) {
        detailPage.drawText(line.text, { x: CONTENT_LEFT + 8, y, size: line.size, font: line.font, color: line.color });
        y -= 11;
      }
      y -= 9;
      detailPage.drawLine({ start: { x: CONTENT_LEFT, y }, end: { x: CONTENT_LEFT + 495, y }, thickness: 0.5, color: rgb(0.9, 0.9, 0.9) });
      y -= 8;
    }
  }

  const lastPage = pdfDoc.getPages()[pdfDoc.getPageCount() - 1];
  drawSignatureLine(
    lastPage,
    70,
    215,
    "Prepared by",
    70 + (145 - regular.widthOfTextAtSize("Prepared by", 9)) / 2,
    regular,
  );
  drawSignatureLine(
    lastPage,
    300,
    465,
    "Administrator",
    300 + (165 - regular.widthOfTextAtSize("Administrator", 9)) / 2,
    regular,
  );

  const pages = pdfDoc.getPages();
  const footerNote = `Generated by LANHS DRMS · ${reportTitle}`;
  for (let index = 0; index < pages.length; index += 1) {
    const current = pages[index];
    drawWatermark(current, logo);
    current.drawText(footerNote, { x: CONTENT_LEFT, y: 62, size: 8, font: regular, color: MUTED_TEXT });
    current.drawText(`Coverage period: ${periodLabel}`, { x: CONTENT_LEFT, y: 46, size: 8, font: regular, color: MUTED_TEXT });
    const pageLabel = `Page ${index + 1} of ${pages.length}`;
    current.drawText(pageLabel, { x: 545 - bold.widthOfTextAtSize(pageLabel, 8), y: 46, size: 8, font: bold, color: MUTED_TEXT });
    current.drawText(appUrl(), { x: CONTENT_LEFT, y: 32, size: 7, font: regular, color: MUTED_TEXT });
  }

  return pdfDoc.save();
}
