"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

/**
 * A thin bar along the top from the moment a link is clicked until the new page is on screen,
 * so a slow page never looks like a dead click. Same-origin links only; downloads and new tabs are left alone.
 */
export function NavProgress() {
  const path = usePathname();
  const search = useSearchParams();
  const [on, setOn] = useState(false);

  useEffect(() => {
    setOn(false);
  }, [path, search]);
  useEffect(() => {
    document.body.classList.toggle("nav-pending", on);
    return () => document.body.classList.remove("nav-pending");
  }, [on]);

  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as HTMLElement | null)?.closest("a");
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin) return;
      if (url.pathname === location.pathname && url.search === location.search) return;
      setOn(true);
    }
    function onStart() {
      setOn(true);
    }
    document.addEventListener("click", onClick, true);
    window.addEventListener("loro:navstart", onStart);
    return () => {
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("loro:navstart", onStart);
    };
  }, []);

  return <div className={`nav-progress ${on ? "on" : ""}`} aria-hidden="true" />;
}
