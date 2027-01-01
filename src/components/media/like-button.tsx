"use client";

import { startTransition, useActionState, useEffect, useState } from "react";
import { Heart } from "lucide-react";
import { initialActionState } from "@/lib/errors";
import { toggleLikeAction } from "@/server/actions/media";
import { cn } from "@/components/ui/primitives";

/** Beğen düğmesi: tıklayınca hemen tepki verir, sonuç sunucudan gelince kesinleşir. */
export function LikeButton({ postId, liked, count, disabled }: { postId: string; liked: boolean; count: number; disabled?: boolean }) {
  const [state, dispatch, pending] = useActionState(toggleLikeAction.bind(null, postId), initialActionState);
  const [view, setView] = useState({ liked, count });
  useEffect(() => setView({ liked, count }), [liked, count]); // sunucudan gelen gerçek değer

  const onClick = () => {
    setView((v) => ({ liked: !v.liked, count: v.count + (v.liked ? -1 : 1) }));
    startTransition(() => dispatch(new FormData()));
  };
  return (
    <div>
      <button
        type="button" onClick={onClick} disabled={disabled || pending} aria-pressed={view.liked}
        className={cn("press inline-flex h-11 items-center gap-2 rounded-lg border px-4 font-display font-semibold disabled:opacity-60",
          view.liked ? "border-danger/50 bg-danger/12 text-danger" : "border-line-strong bg-surface-2 hover:border-danger hover:text-danger")}
      >
        <Heart className={cn("size-5 transition-transform", view.liked && "scale-110 fill-current")} aria-hidden />
        {view.liked ? "Beğendin" : "Beğen"} <span className="font-pixel text-xl">{view.count}</span>
      </button>
      {state.message && !state.ok && <p role="alert" className="mt-2 text-sm text-danger">{state.message}</p>}
    </div>
  );
}
