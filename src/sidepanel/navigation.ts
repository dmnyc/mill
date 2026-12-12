export type MainTabId = 'wallet' | 'explorer' | 'coins' | 'nostr' | 'settings';

export interface MainTabDefinition {
  id: MainTabId;
  label: string;
}

/** Returns the top-level navigation tabs: Wallet, Explorer, Coins, Nostr, Settings. */
export function getMainTabs(): MainTabDefinition[] {
  return [
    { id: 'wallet', label: 'Wallet' },
    { id: 'explorer', label: 'Explorer' },
    { id: 'coins', label: 'Coins' },
    { id: 'nostr', label: 'Nostr' },
    { id: 'settings', label: 'Settings' },
  ];
}
