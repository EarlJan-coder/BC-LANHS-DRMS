import { Resend } from "resend";
import { APP_NAME, ROLE_LABELS, SCHOOL_NAME } from "@/lib/constants";
import type { UserRole } from "@/db/schema";
import { renderWorkflowEmailHtml } from "@/lib/email-template";
import { getSystemSettings } from "@/lib/services/system-settings";

const resend = process.env.RESEND_API_KEY ? new Resend(process.env.RESEND_API_KEY) : null;
const fromEmail = process.env.RESEND_FROM_EMAIL ?? "LANHS DRMS <no-reply@lanhsdrms.online>";

/**
 * The sender for outgoing mail: the admin's saved preference first, then the
 * deployment's RESEND_FROM_EMAIL, then the built-in default. Falls back
 * silently so a settings read failure never blocks an email.
 */
export async function resolveEmailFrom(): Promise<string> {
  try {
    const settings = await getSystemSettings();
    return `${settings.emailFromName} <${settings.emailFromAddress}>`;
  } catch {
    return fromEmail;
  }
}

async function sendRequestNotificationEmail(input: {
  to: string;
  subject: string;
  message: string;
  html?: string;
}) {
  if (!resend) {
    return { ok: false, reason: "RESEND_API_KEY is not configured." };
  }

  try {
    const result = await resend.emails.send({
      from: await resolveEmailFrom(),
      to: input.to,
      subject: input.subject,
      text: input.message,
      html: input.html,
    });
    if (result.error) return { ok: false, reason: result.error.message };
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : "Unable to send email." };
  }

  return { ok: true };
}

function registrationLoginUrl() {
  const fallback = "https://www.lanhsdrms.online/sign-in";
  const configuredBase = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (!configuredBase) return fallback;

  try {
    const baseUrl = new URL(configuredBase);
    if (baseUrl.protocol !== "https:" && baseUrl.protocol !== "http:") return fallback;
    return new URL("/sign-in", baseUrl.origin).toString();
  } catch {
    return fallback;
  }
}

export async function sendWorkflowEmail(input: {
  to?: string | null;
  studentName: string;
  trackingNumber?: string;
  documentType?: string;
  status?: string;
  subject: string;
  instruction: string;
}) {
  if (!input.to) {
    return { ok: false, reason: "Recipient email is missing." };
  }

  const lines = [
    `Good day ${input.studentName},`,
    "",
    input.trackingNumber ? `Tracking number: ${input.trackingNumber}` : null,
    input.documentType ? `Document type: ${input.documentType}` : null,
    input.status ? `Current status: ${input.status.replaceAll("_", " ")}` : null,
    "",
    input.instruction,
    "",
    `Thank you,`,
    `${SCHOOL_NAME} Registrar`,
    "",
    `${APP_NAME} - Student Records and Document Request Management System`,
  ].filter(Boolean);

  return sendRequestNotificationEmail({
    to: input.to,
    subject: input.subject,
    message: lines.join("\n"),
    html: renderWorkflowEmailHtml({
      studentName: input.studentName,
      trackingNumber: input.trackingNumber,
      documentType: input.documentType,
      status: input.status,
      instruction: input.instruction,
    }),
  });
}

export async function sendRegistrationDecisionEmail(input: {
  to: string;
  studentName: string;
  decision: "approved" | "declined";
  note: string;
}) {
  const content = buildRegistrationDecisionEmailContent(input);
  return sendRequestNotificationEmail({ to: input.to, ...content });
}

export async function sendTemporaryAccountCredentialsEmail(input: {
  to: string;
  name: string;
  role: UserRole;
  temporaryPassword: string;
}) {
  const loginUrl = registrationLoginUrl();
  const instruction = "An account has been created for you by the LANHS administrator. Sign in with the email and temporary password below. You will be asked to change the password after your first sign-in.";
  const credentials = [
    `Email: ${input.to}`,
    `Role: ${ROLE_LABELS[input.role]}`,
    `Temporary password: ${input.temporaryPassword}`,
    `Sign in: ${loginUrl}`,
  ].join("\n");

  return sendRequestNotificationEmail({
    to: input.to,
    subject: "Your LANHS DRMS account is ready",
    message: [`Good day ${input.name},`, "", instruction, "", credentials, "", `${SCHOOL_NAME} Registrar`, APP_NAME].join("\n"),
    html: renderWorkflowEmailHtml({
      studentName: input.name,
      details: [
        { label: "Email", value: input.to },
        { label: "Role", value: ROLE_LABELS[input.role] },
        { label: "Temporary password", value: input.temporaryPassword },
      ],
      instruction,
      action: { label: "Sign in", href: loginUrl },
    }),
  });
}

export function buildRegistrationDecisionEmailContent(input: {
  studentName: string;
  decision: "approved" | "declined";
  note: string;
}) {
  const outcome = input.decision === "approved" ? "approved" : "declined";
  const loginUrl = input.decision === "approved" ? registrationLoginUrl() : null;
  const instructions =
    input.decision === "approved"
      ? "Your student account is ready. Sign in with the email address and password you registered with."
      : "Please contact the registrar if you have questions about this decision.";

  const note = input.note.trim();
  const message = [
    `Good day ${input.studentName},`,
    "",
    `Your student account has been ${outcome}.`,
    "",
    ...(note ? [`Registrar note: ${note}`, ""] : []),
    instructions,
    loginUrl ? `Sign-in link: ${loginUrl}` : null,
    "",
    `${SCHOOL_NAME} Registrar`,
    `${APP_NAME} - Student Records and Document Request Management System`,
  ].join("\n");

  return {
    subject: `LANHS DRMS registration ${outcome}`,
    message,
    ...(loginUrl
      ? {
          html: renderWorkflowEmailHtml({
            studentName: input.studentName,
            status: "approved",
            ...(note ? { details: [{ label: "Registrar note", value: note }] } : {}),
            instruction: instructions,
            action: { label: "Go to sign in", href: loginUrl },
          }),
        }
      : {}),
  };
}
