import type { ComponentPropsWithoutRef } from 'react';

type Props = Omit<ComponentPropsWithoutRef<'textarea'>, 'rows' | 'value'> & {
  value: string;
  singleLine?: boolean;
};

// The mirror participates in layout before focus, including after a trailing newline.
export function InlineTextEditor({ className, value, singleLine, onChange, onKeyDown, ...props }: Props) {
  return (
    <div className={`inline-text-editor ${className ?? ''}`}>
      <span aria-hidden="true">{value}{'\u200b'}</span>
      <textarea
        {...props}
        rows={1}
        value={value}
        onChange={(event) => {
          if (singleLine && event.target.value.includes('\n')) {
            event.target.value = event.target.value.replace(/\n+/g, ' ');
          }
          onChange?.(event);
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (singleLine && event.key === 'Enter') {
            event.preventDefault();
            event.currentTarget.blur();
            return;
          }
          onKeyDown?.(event);
        }}
      />
    </div>
  );
}
