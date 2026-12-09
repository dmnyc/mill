import { nip49Decrypt, nip49Encrypt, type Nip49KeySecurity } from './nip49';

interface Nip49WorkerRequest {
  id: number;
  op: 'encrypt' | 'decrypt';
  args: Record<string, unknown>;
}

self.addEventListener('message', (event: MessageEvent<Nip49WorkerRequest>) => {
  const { id, op, args } = event.data;

  void (async () => {
    try {
      if (op === 'encrypt') {
        const result = await nip49Encrypt(
          String(args.privkeyHex ?? ''),
          String(args.password ?? ''),
          {
            logN: typeof args.logN === 'number' ? args.logN : undefined,
            keySecurity:
              args.keySecurity === 0x00 || args.keySecurity === 0x01 || args.keySecurity === 0x02
                ? (args.keySecurity as Nip49KeySecurity)
                : undefined,
          },
        );
        self.postMessage({ id, ok: true, result });
        return;
      }

      if (op === 'decrypt') {
        const result = await nip49Decrypt(
          String(args.ncryptsec ?? ''),
          String(args.password ?? ''),
        );
        self.postMessage({ id, ok: true, result });
        return;
      }

      throw new Error(`Unsupported NIP-49 worker operation: ${String(op)}`);
    } catch (err) {
      self.postMessage({
        id,
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  })();
});
