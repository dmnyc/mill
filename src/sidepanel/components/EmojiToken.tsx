import { useState } from 'react';
import { hideTokenInEmoji, parseSingleEmoji } from '../../ecash/emoji-token';
import { useToast } from './Toast';
import { Button, CopyButton, ErrorText, Field, Input } from './ui';

const CHOICES = [
  '🌾', '🎁', '🥜', '🍞', '☕', '🍺', '🍕', '🎂',
  '🎉', '🧧', '💌', '🌱', '🍀', '🌻', '✨', '🔥',
  '❤️', '👍', '🙏', '👏', '😀', '😂', '🥳', '🫡',
];

/** A token hidden in an emoji, ready to paste into a post or message. */
export function EmojiToken({
  token,
  emoji,
  onEmoji,
}: {
  token: string;
  emoji: string;
  onEmoji: (emoji: string) => void;
}) {
  const { pushToast } = useToast();
  const [choosing, setChoosing] = useState(false);
  const [typed, setTyped] = useState('');
  const own = parseSingleEmoji(typed);

  function choose(next: string) {
    onEmoji(next);
    setTyped('');
    setChoosing(false);
  }

  return (
    <div className="space-y-3">
      <p className="py-2 text-center text-[64px] leading-none" aria-label={`Emoji: ${emoji}`}>
        {emoji}
      </p>
      {choosing ? (
        <div className="space-y-3">
          <div className="grid grid-cols-8 gap-1" role="group" aria-label="Choose an emoji">
            {CHOICES.map((choice) => (
              <button
                key={choice}
                type="button"
                aria-label={choice}
                aria-pressed={choice === emoji}
                onClick={() => choose(choice)}
                className="flex aspect-square items-center justify-center rounded-[var(--radius-control)] text-xl cursor-pointer"
                style={{
                  backgroundColor: choice === emoji ? 'var(--surface-soft)' : 'transparent',
                }}
              >
                {choice}
              </button>
            ))}
          </div>
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (own) choose(own);
            }}
          >
            <Field label="Or use another emoji" htmlFor="ecash-own-emoji">
              <Input
                id="ecash-own-emoji"
                value={typed}
                autoComplete="off"
                onChange={(e) => setTyped(e.target.value)}
                hasError={Boolean(typed.trim()) && !own}
              />
            </Field>
            {typed.trim() && !own ? <ErrorText>Enter one emoji.</ErrorText> : null}
            <div className="grid grid-cols-2 gap-2">
              <Button variant="secondary" size="sm" onClick={() => setChoosing(false)}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={!own}>
                Use emoji
              </Button>
            </div>
          </form>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <Button variant="secondary" size="sm" onClick={() => setChoosing(true)}>
            Change emoji
          </Button>
          <CopyButton
            value={hideTokenInEmoji(token, emoji)}
            label="Copy emoji"
            fullWidth
            onCopied={() => pushToast('Emoji copied', 'success')}
          />
        </div>
      )}
    </div>
  );
}
