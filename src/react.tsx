"use client";

/**
 * React bindings for the EngagePop web SDK (`engagepop/react`). The provider
 * loads the widget once on mount; the hook exposes the typed API. Both are
 * client-only ("use client") and SSR-safe — nothing touches the DOM until
 * the effect runs in the browser.
 */

import { Fragment, createElement, useEffect, useMemo, type ReactNode } from "react";
import {
  convert,
  identify,
  init,
  pushSupported,
  reset,
  subscribePush,
  track,
  type Attributes,
  type ConvertProps,
  type InitOptions,
  type TrackProps,
} from "./index.js";

export interface EngagePopProviderProps extends InitOptions {
  children?: ReactNode;
}

/**
 * Loads the EngagePop widget. Mount once, high in the tree:
 *
 *   <EngagePopProvider siteKey="ep_...">
 *     <App />
 *   </EngagePopProvider>
 *
 * Note: the widget evaluates page targeting when it loads. In an SPA,
 * campaigns/feed items targeted at specific paths match the URL at load time —
 * same behavior as the script snippet.
 */
export function EngagePopProvider({ siteKey, cdnUrl, serviceWorkerPath, children }: EngagePopProviderProps) {
  useEffect(() => {
    init({ siteKey, cdnUrl, serviceWorkerPath }).catch(() => {
      // Blocked or offline — the widget is progressive enhancement; never
      // break the host app over it.
    });
  }, [siteKey, cdnUrl, serviceWorkerPath]);

  return createElement(Fragment, null, children);
}

export interface EngagePopApi {
  identify: (attributes: Attributes) => void;
  reset: () => void;
  track: (type: string, props?: TrackProps) => void;
  convert: (props?: ConvertProps) => void;
  subscribePush: () => Promise<boolean>;
  pushSupported: () => boolean;
}

/** Typed access to the EngagePop API from any component under the provider. */
export function useEngagePop(): EngagePopApi {
  return useMemo(
    () => ({ identify, reset, track, convert, subscribePush, pushSupported }),
    [],
  );
}

export type { Attributes, ConvertProps, InitOptions, TrackProps };
