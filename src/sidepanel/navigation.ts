export type MainTabId = 'wallet' | 'explorer' | 'nostr' | 'settings';

/** Screens about the selected wallet. They open from the Wallet screen and lead back to it. */
export type WalletSubscreenId = 'ecash' | 'coins';

/** Every screen in the unlocked panel. */
export type ScreenId = MainTabId | WalletSubscreenId;

const SCREEN_IDS: readonly ScreenId[] = [
  'wallet',
  'explorer',
  'nostr',
  'ecash',
  'coins',
  'settings',
];

export interface MainTabDefinition {
  id: MainTabId;
  label: string;
}

/** Returns the bottom tab bar: Wallet, Explorer, Nostr, Settings. */
export function getMainTabs(): MainTabDefinition[] {
  return [
    { id: 'wallet', label: 'Wallet' },
    { id: 'explorer', label: 'Explorer' },
    { id: 'nostr', label: 'Nostr' },
    { id: 'settings', label: 'Settings' },
  ];
}

export function isScreenId(value: string | null): value is ScreenId {
  return SCREEN_IDS.includes(value as ScreenId);
}

/** The tab to highlight for a screen. */
export function tabForScreen(screen: ScreenId): MainTabId {
  return screen === 'ecash' || screen === 'coins' ? 'wallet' : screen;
}
