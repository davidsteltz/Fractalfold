/**
 * Safely checks if the application is running inside an embedded iframe
 * (such as Google AI Studio's preview panel or sandbox container).
 *
 * Checks `window.self !== window.top` wrapped in a try/catch (treating cross-origin
 * access restrictions as embedded). Also honors an explicit `?safe=1` query parameter
 * for manual safety fallback.
 */
export function isEmbeddedPreviewContext(): boolean {
  if (typeof window === 'undefined') return false;

  // Manual fallback via query parameter
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('safe') === '1') {
      return true;
    }
  } catch {
    // Ignore URL parsing errors
  }

  try {
    return window.self !== window.top;
  } catch {
    // Cross-origin access to window.top throws a SecurityError/DOMException inside sandboxed iframes,
    // which conclusively confirms the document is running in an embedded context.
    return true;
  }
}

export interface PreviewSafetyProfile {
  /** Whether the document is running inside an embedded iframe or ?safe=1 mode */
  isEmbedded: boolean;
  /** DPR cap: 1.0 inside embedded iframes to prevent GPU memory contention, 1.25x in standalone tabs */
  dprCap: number;
  /** Whether to prefer RGBA8 / Reinhard tone mapping to avoid heavy float FBO memory hangs */
  skipFloatHdr: boolean;
  /** Base raymarch step budget for 3D fractals */
  baseRaymarchSteps: number;
  /** Depth prepass raymarch step budget */
  depthPrepassSteps: number;
  /** Maximum progressive stillness accumulation passes */
  maxProgressiveSamples: number;
}

export function getPreviewSafetyProfile(): PreviewSafetyProfile {
  const isEmbedded = isEmbeddedPreviewContext();
  return {
    isEmbedded,
    dprCap: isEmbedded ? 1.0 : 1.25,
    skipFloatHdr: isEmbedded,
    baseRaymarchSteps: isEmbedded ? 52 : 96,
    depthPrepassSteps: isEmbedded ? 36 : 56,
    maxProgressiveSamples: isEmbedded ? 12 : 48,
  };
}
