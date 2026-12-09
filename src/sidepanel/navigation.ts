export type MainTabId = 'wallet' | 'mine' | 'coins' | 'settings';

export interface MainTabDefinition {
  id: MainTabId;
  label: string;
}

/**
 * Returns the top-level navigation tabs for the active build flavor:
 * - `store` (`miningEnabled = false`): 3 tabs — Wallet, Coins, Node & Settings
 * - `full` (`miningEnabled = true`): 4 tabs — Wallet, Mine, Coins, Settings
 */
export function getMainTabs(miningEnabled: boolean): MainTabDefinition[] {
  if (!miningEnabled) {
    return [
      { id: 'wallet', label: 'Wallet' },
      { id: 'coins', label: 'Coins' },
      { id: 'settings', label: 'Node & Settings' },
    ];
  }
  return [
    { id: 'wallet', label: 'Wallet' },
    { id: 'mine', label: 'Mine' },
    { id: 'coins', label: 'Coins' },
    { id: 'settings', label: 'Settings' },
  ];
}
