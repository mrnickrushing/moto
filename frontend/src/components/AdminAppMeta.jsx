import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import "@/lib/installPrompt";

const SITE_MANIFEST = "/manifest.json";
const ADMIN_MANIFEST = "/admin-manifest.json";

// Tags that make "Add to Home Screen" on iPhone open the admin as its own
// full-screen app, named "MOTO Admin" instead of the page title.
const ADMIN_META = {
  "apple-mobile-web-app-capable": "yes",
  "mobile-web-app-capable": "yes",
  "apple-mobile-web-app-title": "MOTO Admin",
  "apple-mobile-web-app-status-bar-style": "black",
};

function setMeta(name, content) {
  let el = document.head.querySelector(`meta[name="${name}"]`);
  if (content == null) {
    if (el && el.dataset.adminApp) el.remove();
    return;
  }
  if (!el) {
    el = document.createElement("meta");
    el.setAttribute("name", name);
    el.dataset.adminApp = "1";
    document.head.appendChild(el);
  }
  el.setAttribute("content", content);
}

// While an /admin page is open the page points at the admin manifest, so
// installing from there gives an app that starts at /admin, stays inside
// /admin, and carries the admin's name. Everywhere else the public site's
// manifest is put back, so installing the public site is unchanged.
export default function AdminAppMeta() {
  const { pathname } = useLocation();
  const admin = pathname === "/admin" || pathname.startsWith("/admin/");

  useEffect(() => {
    const link = document.head.querySelector('link[rel="manifest"]');
    const want = admin ? ADMIN_MANIFEST : SITE_MANIFEST;
    if (link && link.getAttribute("href") !== want) link.setAttribute("href", want);
    for (const [name, content] of Object.entries(ADMIN_META)) {
      setMeta(name, admin ? content : null);
    }
  }, [admin]);

  return null;
}
