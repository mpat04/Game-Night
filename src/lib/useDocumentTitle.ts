"use client";

import { useEffect } from "react";

export const SITE_NAME = "Game Night";

/**
 * Keep the browser tab (and what screen readers announce on navigation) in step with the
 * screen: "Lobby KXRT-7M2P · Game Night". Pass null to leave the title alone. When the
 * owner goes away (a dialog closing), the title it replaced comes back.
 */
export function useDocumentTitle(title: string | null) {
  useEffect(() => {
    if (title === null) return;
    const before = document.title;
    const full = title ? `${title} · ${SITE_NAME}` : SITE_NAME;
    document.title = full;
    // Next writes the route's metadata title after a client navigation; put ours back on top.
    const t = setTimeout(() => { if (document.title !== full) document.title = full; }, 50);
    return () => {
      clearTimeout(t);
      if (document.title === full) document.title = before;
    };
  }, [title]);
}
