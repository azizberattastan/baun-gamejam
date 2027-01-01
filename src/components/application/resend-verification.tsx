"use client";

import { useState, useTransition } from "react";
import { resendVerificationAction } from "@/server/actions/auth";
import { Alert, Button } from "@/components/ui/primitives";
import type { ActionState } from "@/lib/errors";

export function ResendVerification() {
  const [pending, start] = useTransition();
  const [res, setRes] = useState<ActionState | null>(null);
  return (
    <div className="space-y-3">
      <Button variant="secondary" disabled={pending} onClick={() => start(async () => setRes(await resendVerificationAction()))}>
        {pending ? "Gönderiliyor…" : "Doğrulama e-postasını tekrar gönder"}
      </Button>
      {res?.message && <Alert kind={res.ok ? "success" : "error"}>{res.message}</Alert>}
    </div>
  );
}
