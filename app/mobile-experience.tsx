"use client";

import { useEffect, useState } from "react";

type NavigatorWithStandalone = Navigator & {
  standalone?: boolean;
};

function isStandaloneMode() {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as NavigatorWithStandalone).standalone === true
  );
}

function isIosSafari() {
  const iosDevice =
    /iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const safari = /Safari/i.test(navigator.userAgent);
  const otherIosBrowser = /CriOS|FxiOS|EdgiOS|OPiOS/i.test(navigator.userAgent);

  return iosDevice && safari && !otherIosBrowser;
}

export function MobileExperience() {
  const [showInstallGuide, setShowInstallGuide] = useState(false);

  useEffect(() => {
    const displayMode = window.matchMedia("(display-mode: standalone)");

    const syncDisplayMode = () => {
      const standalone = isStandaloneMode();
      document.documentElement.dataset.displayMode = standalone ? "standalone" : "browser";
      setShowInstallGuide(isIosSafari() && !standalone);
    };

    const blockBrowserMenu = (event: Event) => event.preventDefault();

    syncDisplayMode();
    displayMode.addEventListener("change", syncDisplayMode);
    document.addEventListener("contextmenu", blockBrowserMenu);
    document.addEventListener("dragstart", blockBrowserMenu);

    if ("serviceWorker" in navigator && window.isSecureContext) {
      void navigator.serviceWorker.register("/sw.js");
    }

    return () => {
      displayMode.removeEventListener("change", syncDisplayMode);
      document.removeEventListener("contextmenu", blockBrowserMenu);
      document.removeEventListener("dragstart", blockBrowserMenu);
    };
  }, []);

  return (
    <>
      <section className="orientation-guard" role="status" aria-live="polite">
        <span aria-hidden="true">↻</span>
        <strong>请使用竖屏浏览</strong>
        <p>旋转手机后即可继续体验音爆</p>
      </section>

      {showInstallGuide && (
        <aside className="install-guide" aria-label="添加到主屏幕提示">
          <div>
            <strong>获得全屏沉浸体验</strong>
            <span>轻点 Safari 的“分享”，再选择“添加到主屏幕”</span>
          </div>
          <button
            type="button"
            aria-label="关闭添加到主屏幕提示"
            onClick={() => setShowInstallGuide(false)}
          >
            ×
          </button>
        </aside>
      )}
    </>
  );
}
