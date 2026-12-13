import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

/**
 * Respect the OS "Reduce Transparency" setting where the platform exposes it.
 * Unknown platforms stay false so the visual style is unchanged there.
 */
export function useReducedTransparency(): boolean {
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    const info = AccessibilityInfo as any;
    if (typeof info.isReduceTransparencyEnabled !== 'function') return;

    let active = true;
    void info.isReduceTransparencyEnabled()
      .then((value: boolean) => {
        if (active) setReduced(Boolean(value));
      })
      .catch(() => {});

    const subscription = typeof info.addEventListener === 'function'
      ? info.addEventListener('reduceTransparencyChanged', (value: boolean) => setReduced(Boolean(value)))
      : null;

    return () => {
      active = false;
      subscription?.remove?.();
    };
  }, []);

  return reduced;
}
