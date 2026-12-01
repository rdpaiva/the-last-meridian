const DISMISS_KEY = "lastMeridian_mobileDismissed";

/**
 * True on phone-sized touch screens (coarse primary pointer + narrow viewport).
 * Resized desktop windows and desktop/mouse setups return false.
 */
export function isMobileTouchViewport(
  matchMedia: ((query: string) => { matches: boolean }) | undefined =
    typeof window !== "undefined" ? window.matchMedia?.bind(window) : undefined,
): boolean {
  if (!matchMedia) return false;
  return matchMedia("(pointer: coarse) and (max-width: 900px)").matches;
}

function isDismissed(): boolean {
  try {
    return sessionStorage.getItem(DISMISS_KEY) === "1";
  } catch {
    return false;
  }
}

function markDismissed(): void {
  try {
    sessionStorage.setItem(DISMISS_KEY, "1");
  } catch {
    // Non-essential — stays dismissed for this DOM lifetime anyway.
  }
}

/**
 * Friendly landing card for phone visitors (e.g. YouTube mobile clicks).
 * Offers one-tap link saving/sharing for desktop play and lets visitors watch
 * the Story Primer right on their phone, while still allowing "Continue anyway"
 * for tablets with Bluetooth keyboards or controllers.
 */
export function maybeShowMobileNotice(
  root: HTMLElement | null,
  onWatchPrimer: () => void,
): void {
  if (!root || isDismissed() || !isMobileTouchViewport()) return;

  root.innerHTML = `
    <div class="mobile-notice-card" role="dialog" aria-modal="true" aria-labelledby="mobile-notice-title">
      <div class="mobile-notice-eyebrow">THE LAST MERIDIAN</div>
      <h2 id="mobile-notice-title">Built for Desktop &amp; Controller</h2>
      <p>
        Flight and combat require a keyboard, mouse, or gamepad. Save this link
        to play on your computer — or watch the Story Primer right here.
      </p>
      <div class="mobile-notice-actions">
        <button type="button" id="mobile-share" class="mobile-notice-primary">SAVE / SHARE LINK</button>
        <button type="button" id="mobile-primer" class="mobile-notice-secondary">WATCH STORY PRIMER</button>
        <button type="button" id="mobile-continue" class="mobile-notice-ghost">Continue anyway</button>
      </div>
    </div>`;
  root.classList.add("open");

  const close = (persist: boolean): void => {
    if (persist) markDismissed();
    root.classList.remove("open");
  };

  const shareBtn = root.querySelector<HTMLButtonElement>("#mobile-share");
  shareBtn?.addEventListener("click", () => {
    const url = `${window.location.origin}${window.location.pathname}`;
    const flash = (label: string): void => {
      shareBtn.textContent = label;
      window.setTimeout(() => {
        shareBtn.textContent = "SAVE / SHARE LINK";
      }, 2400);
    };
    if (typeof navigator.share === "function") {
      navigator
        .share({
          title: "The Last Meridian",
          text: "Browser-based 2.5D space carrier combat — play on desktop or controller.",
          url,
        })
        .catch(() => {
          // User cancelled native share sheet — stay quiet.
        });
      return;
    }
    if (navigator.clipboard) {
      navigator.clipboard.writeText(url).then(
        () => flash("LINK COPIED — OPEN ON DESKTOP"),
        () => flash("COPY ADDRESS BAR TO SAVE"),
      );
    } else {
      flash("COPY ADDRESS BAR TO SAVE");
    }
  });

  root.querySelector<HTMLButtonElement>("#mobile-primer")?.addEventListener("click", () => {
    close(false);
    onWatchPrimer();
  });

  root.querySelector<HTMLButtonElement>("#mobile-continue")?.addEventListener("click", () => {
    close(true);
  });
}
