import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { getCurrentDbUser } from "@/lib/auth";
import { recordAuditedAction } from "@/lib/services/audit-log";
import { assertAdmin, updatePortalAccount } from "@/lib/services/account-admin";
import { userAccountUpdateSchema } from "@/lib/validators";
import { AppError } from "@/lib/utils";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const actor = await getCurrentDbUser();
    if (!actor) return NextResponse.json({ error: "Please sign in to continue." }, { status: 401 });
    assertAdmin(actor);

    const { id } = await params;
    const values = userAccountUpdateSchema.parse(await request.json());
    const updated = await updatePortalAccount(id, values);

    await recordAuditedAction({
      action: "user.update",
      actorRole: "admin",
      entityType: "user",
      entityId: id,
      actorUserId: actor.id,
      referenceId: id,
      metadata: { email: updated.email, role: updated.role },
    });

    return NextResponse.json({ ok: true, user: updated });
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json({ error: error.issues[0]?.message ?? "Invalid account details." }, { status: 400 });
    }
    if (error instanceof AppError) return NextResponse.json({ error: error.message }, { status: error.status });
    if (error instanceof SyntaxError) return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
    return NextResponse.json({ error: "Unable to update the account right now." }, { status: 500 });
  }
}
