/// <reference types="vite/client" />

declare const __MILL_TARGET__: 'chrome' | 'firefox';
declare const __MILL_VERSION__: string;
/** `<commit count>.<short sha>[-dirty]`, or empty outside a git checkout. */
declare const __MILL_BUILD__: string;
declare const __MILL_FLAVOR__: 'store' | 'full';
declare const __MILL_MINING__: boolean;
