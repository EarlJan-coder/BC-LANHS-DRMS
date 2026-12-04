"use client";

import { useEffect, useState } from "react";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { subscribeToActionSuccess } from "@/lib/action-toast";

type ActionSuccess = { title: string; message: string };

export function ActionSuccessProvider({ children }: { children: React.ReactNode }) {
  const [success, setSuccess] = useState<ActionSuccess | null>(null);

  useEffect(() => subscribeToActionSuccess(setSuccess), []);

  return (
    <>
      {children}
      <Modal
        open={success !== null}
        onClose={() => setSuccess(null)}
        title={success?.title ?? "Action completed"}
        className="max-w-md text-center"
      >
        <div className="flex flex-col items-center gap-4 py-2">
          <span className="grid size-16 place-items-center rounded-full bg-emerald-50 text-emerald-700 ring-8 ring-emerald-50/60">
            <Check className="size-8" strokeWidth={3} aria-hidden="true" />
          </span>
          <p role="status" className="max-w-sm text-sm leading-6 text-slate-700">
            {success?.message}
          </p>
          <Button type="button" tone="success" onClick={() => setSuccess(null)} className="min-w-28">
            Done
          </Button>
        </div>
      </Modal>
    </>
  );
}
