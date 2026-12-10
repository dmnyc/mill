import { FileDown, PenLine } from 'lucide-react';
import { useState } from 'react';
import { useToast } from './Toast';
import { Button } from './ui';

export const BLANK_SHEET_FILENAME = 'mill-blank-recovery-sheet.pdf';

/**
 * Generate and download the blank, handwriting-friendly recovery sheet. It contains no
 * secrets. The PDF writer is loaded on demand to keep it out of the main side-panel bundle.
 */
export async function downloadBlankRecoverySheet(): Promise<string> {
  const { buildBlankScrupleRecoverySheetPdf } = await import('../../backup/paper-backup');
  const bytes = buildBlankScrupleRecoverySheetPdf();
  const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'application/pdf' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = BLANK_SHEET_FILENAME;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return BLANK_SHEET_FILENAME;
}

export function useBlankSheetDownload() {
  const { pushToast } = useToast();
  const [busy, setBusy] = useState(false);
  async function download() {
    if (busy) return;
    setBusy(true);
    try {
      const filename = await downloadBlankRecoverySheet();
      pushToast(`Downloaded ${filename}. Print it, then fill it in by hand.`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to create the sheet', 'danger');
    } finally {
      setBusy(false);
    }
  }
  return { busy, download };
}

/** Inline nudge shown next to a freshly revealed recovery phrase. */
export function BlankSheetPrompt() {
  const { busy, download } = useBlankSheetDownload();
  return (
    <div
      className="space-y-2.5 rounded-xl border p-3"
      style={{ backgroundColor: 'var(--surface-soft)', borderColor: 'var(--border-default)' }}
    >
      <div className="flex items-center gap-2">
        <PenLine className="h-4 w-4 shrink-0" style={{ color: 'var(--accent-strong)' }} />
        <p className="text-xs font-semibold" style={{ color: 'var(--text-strong)' }}>
          Write it on paper
        </p>
      </div>
      <p className="text-[11px] leading-relaxed text-pretty" style={{ color: 'var(--text-secondary)' }}>
        Print a blank recovery sheet and copy the words by hand. The sheet contains no keys.
      </p>
      <Button variant="secondary" size="sm" fullWidth onClick={() => void download()} loading={busy}>
        <FileDown className="h-3.5 w-3.5" aria-hidden />
        <span>Download blank sheet</span>
      </Button>
    </div>
  );
}
