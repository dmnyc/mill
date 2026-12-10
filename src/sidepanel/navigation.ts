export type MainTabId = 'wallet' | 'explorer' | 'mine' | 'coins' | 'nostr' | 'settings';

export interface MainTabDefinition {
  id: MainTabId;
  label: string;
}

/**
 * Returns the top-level navigation tabs for the active build flavor:
 * - `store` (`miningEnabled = false`): 5 tabs — Wallet, Explorer, Coins, Nostr, Settings
 * - `full` (`miningEnabled = true`): 5 tabs — Wallet, Mine, Coins, Nostr, Settings
 */
export function getMainTabs(miningEnabled: boolean): MainTabDefinition[] {
  if (!miningEnabled) {
    return [
      { id: 'wallet', label: 'Wallet' },
      { id: 'explorer', label: 'Explorer' },
      { id: 'coins', label: 'Coins' },
      { id: 'nostr', label: 'Nostr' },
      { id: 'settings', label: 'Settings' },
    ];
  }
  return [
    { id: 'wallet', label: 'Wallet' },
    { id: 'mine', label: 'Mine' },
    { id: 'coins', label: 'Coins' },
    { id: 'nostr', label: 'Nostr' },
    { id: 'settings', label: 'Settings' },
  ];
}
