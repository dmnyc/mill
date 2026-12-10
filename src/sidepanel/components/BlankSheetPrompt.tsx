import { FileDown, PenLine } from 'lucide-react';
import { useState } from 'react';
import { useToast } from './Toast';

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
      className="flex items-center gap-3 rounded-xl border p-3"
      style={{ backgroundColor: 'var(--surface-soft)', borderColor: 'var(--border-default)' }}
    >
      <PenLine className="h-4 w-4 shrink-0" style={{ color: 'var(--accent-strong)' }} />
      <div className="min-w-0 flex-1">
        <p className="text-xs font-semibold" style={{ color: 'var(--text-strong)' }}>
          Write it on paper
        </p>
        <p className="text-[11px] leading-snug text-pretty" style={{ color: 'var(--text-secondary)' }}>
          Print a blank recovery sheet and copy the words by hand. It contains no keys.
        </p>
      </div>
      <button
        type="button"
        onClick={() => void download()}
        disabled={busy}
        className="inline-flex shrink-0 items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold cursor-pointer disabled:opacity-60"
        style={{
          borderColor: 'var(--border-default)',
          color: 'var(--accent-strong)',
        }}
      >
        <FileDown className={`h-3.5 w-3.5 ${busy ? 'animate-pulse' : ''}`} aria-hidden />
        <span>Get sheet</span>
      </button>
    </div>
  );
}
