import { ArrowLeft } from 'lucide-react';
import type { ReactNode } from 'react';
import { IconButton } from './ui';

/** Frame for a screen about one wallet: a way back, and the name of the wallet it belongs to. */
export function WalletSubscreen({
  title,
  walletName,
  onBack,
  children,
}: {
  title: string;
  walletName: string | undefined;
  onBack: () => void;
  children: ReactNode;
}) {
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-1.5">
        <IconButton quiet label="Back to wallet" className="-ml-1.5 shrink-0" onClick={onBack}>
          <ArrowLeft className="h-4 w-4" />
        </IconButton>
        <h1 className="shrink-0 text-sm font-semibold" style={{ color: 'var(--text-strong)' }}>
          {title}
        </h1>
        {walletName ? (
          <span
            className="ml-auto min-w-0 truncate pl-3 text-xs"
            style={{ color: 'var(--text-secondary)' }}
            title={walletName}
          >
            {walletName}
          </span>
        ) : null}
      </div>
      {children}
    </div>
  );
}
