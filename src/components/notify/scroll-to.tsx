"use client";

import { useEffect } from "react";

/** Bildirimden gelindiğinde ilgili öğeyi görünür alana kaydırır (sunucu yönlendirmesinde # parçası korunmayabildiği için). */
export function ScrollTo({ id }: { id: string }) {
  useEffect(() => {
    document.getElementById(id)?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [id]);
  return null;
}
