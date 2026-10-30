import { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';

interface Props {
  text: string;
  /** Return false to reject the input (the editor stays open). */
  onCommit: (text: string) => boolean | Promise<boolean>;
  disabled?: boolean;
  className?: string;
  /** Marks the cell as changed; the key should change per tick so the flash replays. */
  changed?: boolean;
  title?: string;
}

/** A mono value that turns into an input on double-click (Enter commits, Escape cancels). */
export function EditableValue({ text, onCommit, disabled, className, changed, title }: Props) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(text);
  const [invalid, setInvalid] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editing) inputRef.current?.select();
  }, [editing]);

  if (editing)
    return (
      <input
        ref={inputRef}
        value={draft}
        onChange={(e) => {
          setDraft(e.target.value);
          setInvalid(false);
        }}
        onBlur={() => setEditing(false)}
        onKeyDown={async (e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            setEditing(false);
          } else if (e.key === 'Enter') {
            e.preventDefault();
            const ok = await onCommit(draft);
            if (ok) setEditing(false);
            else setInvalid(true);
          }
        }}
        aria-invalid={invalid}
        className={cn(
          'h-5 w-full rounded border bg-background px-1 font-mono text-xs outline-none focus:border-ring',
          invalid && 'border-destructive',
          className,
        )}
        spellCheck={false}
      />
    );

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: double-click opens the editor; the value stays selectable text
    <span
      data-changed={changed ? 'true' : undefined}
      title={title ?? (disabled ? undefined : 'Double-click to edit')}
      className={cn(
        'inline-block w-full select-text rounded px-1 font-mono text-xs tabular-nums',
        !disabled && 'cursor-text',
        className,
      )}
      onDoubleClick={() => {
        if (disabled) return;
        setDraft(text);
        setInvalid(false);
        setEditing(true);
      }}
    >
      {text}
    </span>
  );
}
