import { useEffect, useState } from "react";
import { Download, Share, X } from "lucide-react";
import { subscribeInstall, promptInstall, isStandalone, isIOS } from "@/lib/installPrompt";

const DISMISS_KEY = "moto-admin-install-dismissed";

// Offers to install the admin as an app on this device. Shown only in a
// browser tab (never inside the installed app), and only until dismissed.
export default function InstallAdminApp() {
  const [canPrompt, setCanPrompt] = useState(false);
  const [hidden, setHidden] = useState(() => {
    try {
      return isStandalone() || localStorage.getItem(DISMISS_KEY) === "1";
    } catch {
      return isStandalone();
    }
  });

  useEffect(() => subscribeInstall((e) => setCanPrompt(Boolean(e))), []);

  const ios = isIOS();
  if (hidden || (!canPrompt && !ios)) return null;

  const dismiss = () => {
    try {
      localStorage.setItem(DISMISS_KEY, "1");
    } catch {
      /* private mode: hide for this visit only */
    }
    setHidden(true);
  };

  return (
    <div
      data-testid="install-admin-app"
      className="border-2 border-brand-cyan bg-black p-4 mb-8 flex items-start sm:items-center justify-between gap-4"
    >
      <div className="flex items-start sm:items-center gap-3">
        {ios ? <Share className="text-brand-cyan shrink-0" size={22} /> : <Download className="text-brand-cyan shrink-0" size={22} />}
        <div>
          <p className="font-mono uppercase text-xs tracking-widest text-white">Get the admin app</p>
          <p className="text-sm text-zinc-400 mt-1">
            {ios
              ? "Tap Share, then “Add to Home Screen”. MOTO Admin opens straight to this page."
              : "Install MOTO Admin on this device. It opens straight to this page in its own window."}
          </p>
        </div>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        {!ios && (
          <button
            data-testid="install-admin-app-button"
            onClick={async () => {
              if (await promptInstall()) setHidden(true);
            }}
            className="font-mono uppercase text-xs tracking-widest px-4 py-2 bg-brand-cyan text-black hover:bg-brand-yellow transition-colors"
          >
            Install
          </button>
        )}
        <button onClick={dismiss} title="Dismiss" className="w-9 h-9 flex items-center justify-center text-zinc-500 hover:text-white">
          <X size={16} />
        </button>
      </div>
    </div>
  );
}
