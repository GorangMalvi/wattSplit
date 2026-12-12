import { Button } from '@/components/ui';
import { Capacitor } from '@capacitor/core';
import { useEffect, useState } from 'react';
import { APP_VERSION, LATEST_APK_URL, checkForUpdate } from '../appUpdate';

// Android app only (the website is always the latest): "Update available"
// when GitHub has a newer release. "Later" hides it until the next launch.
// Never in the Google Play build: Play only allows updates through Play.
function UpdateBanner({ enabled = Capacitor.isNativePlatform() && !import.meta.env.VITE_PLAY_STORE }) {
  const [update, setUpdate] = useState(null);
  const [opening, setOpening] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    checkForUpdate().then(setUpdate);
  }, [enabled]);

  if (!update) return null;

  const download = async () => {
    setOpening(true);
    try {
      // The phone's browser downloads the APK, then Android offers to install it.
      const { Browser } = await import('@capacitor/browser');
      await Browser.open({ url: LATEST_APK_URL });
    } catch {
      window.open(LATEST_APK_URL, '_blank');
    } finally {
      setOpening(false);
    }
  };

  return (
    <div className="bg-primary px-4 py-2 text-sm text-primary-foreground md:px-6 lg:px-8" role="status">
      <div className="mx-auto flex max-w-app flex-wrap items-center justify-between gap-2">
        <span>
          <span className="font-semibold">Update available: v{update.version}</span>
          <span className="opacity-80"> (you have v{APP_VERSION})</span>
        </span>
        <span className="flex gap-2">
          <Button variant="ghost"
            onClick={download}
            disabled={opening}
            className="min-w-11 bg-card px-3 text-sm font-semibold text-primary hover:bg-accent"
          >
            {opening ? 'Opening…' : 'Update'}
          </Button>
          <Button variant="ghost"
            onClick={() => setUpdate(null)}
            className="min-w-11 px-3 text-primary-foreground underline hover:bg-primary-foreground/10 hover:text-primary-foreground focus-visible:ring-primary-foreground focus-visible:ring-offset-primary"
          >
            Later
          </Button>
        </span>
      </div>
    </div>
  );
}

export default UpdateBanner;
