"use server";

import { revalidatePath, revalidateTag } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { clientInfo, getCurrentUser } from "@/lib/auth/session";
import { type ActionState, runAction } from "@/lib/errors";
import { enforceRateLimit } from "@/lib/rate-limit";
import { REPORT_REASONS } from "@/lib/media-rules";
import * as svc from "@/server/services/media";

const expired: ActionState = { ok: false, message: "Bu işlem için giriş yapmalısınız." };
async function actor() {
  const user = await getCurrentUser();
  return user && !user.mustChangePassword ? user : null;
}
const refresh = (postId?: string) => {
  if (postId) revalidatePath(`/medya/${postId}`);
  revalidatePath("/medya");
  revalidateTag("public"); // ana sayfa ve etkinlik sayfasındaki galeri önizlemeleri
  revalidatePath("/panel/medya");
};
type Target = { postId: string } | { commentId: string };

export async function toggleLikeAction(postId: string, _: ActionState, __: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  return runAction(async () => {
    await enforceRateLimit("like", user.id, 60, 60);
    await svc.toggleLike(user, postId);
    refresh(postId);
    return { ok: true };
  });
}

export async function addCommentAction(postId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  return runAction(async () => {
    await enforceRateLimit("comment", user.id, 15, 300);
    const { ip } = await clientInfo();
    await svc.addComment(user, postId, String(fd.get("body") ?? ""), ip);
    refresh(postId);
    return { ok: true };
  });
}

export async function deleteCommentAction(commentId: string, _: ActionState, __: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  return runAction(async () => {
    const { ip } = await clientInfo();
    refresh(await svc.deleteComment(user, commentId, ip));
    return { ok: true, message: "Yorum silindi." };
  });
}

export async function removeOwnTagAction(postId: string, _: ActionState, __: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  await svc.removeOwnTag(user, postId);
  refresh(postId);
  return { ok: true, message: "Etiketin kaldırıldı." };
}

export async function updatePostAction(postId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  return runAction(async () => {
    const { ip } = await clientInfo();
    await svc.updatePost(user, postId, { caption: String(fd.get("caption") ?? ""), visibility: fd.get("visibility") === "PUBLIC" ? "PUBLIC" : "EVENT", albumId: String(fd.get("albumId") ?? "") || null }, ip);
    refresh(postId);
    return { ok: true, message: "Paylaşım güncellendi." };
  });
}

export async function deletePostAction(postId: string, backTo: string, _: ActionState, __: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  const result = await runAction(async () => {
    const { ip } = await clientInfo();
    await svc.deletePost(user, postId, ip);
    refresh();
    return { ok: true, message: "Paylaşım silindi." };
  });
  // Ayrıntı sayfasından silindiyse sayfa artık yok: galeriye dön.
  if (result.ok && backTo.startsWith("/") && !backTo.startsWith("//")) redirect(backTo);
  return result;
}

export async function reportAction(target: Target, _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  const p = z.object({ reason: z.enum(REPORT_REASONS, { message: "Bir neden seçin." }), note: z.string().trim().max(300).optional() }).safeParse({ reason: fd.get("reason") ?? "", note: fd.get("note") ?? undefined });
  if (!p.success) return { ok: false, message: p.error.issues[0].message };
  return runAction(async () => {
    await enforceRateLimit("report", user.id, 10, 600);
    const { ip } = await clientInfo();
    const r = await svc.reportContent(user, target, p.data.reason, p.data.note || undefined, ip);
    refresh();
    return { ok: true, message: r.autoHidden ? "Bildirimin alındı. İçerik inceleme bitene kadar gizlendi." : "Bildirimin alındı; organizatörler inceleyecek." };
  });
}

export async function resolveReportsAction(target: Target, decision: "UPHELD" | "DISMISSED", _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  return runAction(async () => {
    const { ip } = await clientInfo();
    await svc.resolveReports(user, target, decision, String(fd.get("reason") ?? "").trim().slice(0, 300) || undefined, ip);
    refresh("postId" in target ? target.postId : undefined);
    return { ok: true, message: decision === "UPHELD" ? "İçerik gizlendi; sahibine bildirildi." : "Şikâyet kapatıldı; içerik görünür." };
  });
}

export async function saveAlbumAction(eventId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  return runAction(async () => {
    const { ip } = await clientInfo();
    await svc.saveAlbum(user, eventId, { id: String(fd.get("id") ?? "") || undefined, title: String(fd.get("title") ?? ""), description: String(fd.get("description") ?? "") }, ip);
    refresh();
    return { ok: true, message: "Albüm kaydedildi." };
  });
}

export async function deleteAlbumAction(albumId: string, _: ActionState, __: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  return runAction(async () => {
    const { ip } = await clientInfo();
    await svc.deleteAlbum(user, albumId, ip);
    refresh();
    return { ok: true, message: "Albüm silindi; paylaşımlar albümsüz kaldı." };
  });
}
