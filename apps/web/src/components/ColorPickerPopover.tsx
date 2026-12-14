import { type CSSProperties, useRef, useState } from 'react';
import { Icon } from './Icon';
import type { Translate } from '../localization';
import { colorChoices, defaultPaperColor, isHexColor, mergeColorOptions } from '../taskUtils';
import './ColorPickerPopover.css';

export function ColorPickerPopover({ color, colorOptions = [], label, onChange, t, clearable = true }: {
  color: string;
  colorOptions?: string[];
  label: string;
  onChange: (color: string) => void;
  t: Translate;
  clearable?: boolean;
}) {
  const panel = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState('');
  const [custom, setCustom] = useState(defaultPaperColor);
  const choices = mergeColorOptions(colorChoices, colorOptions, color ? [color] : []);
  const commit = (value: string) => {
    panel.current?.close();
    onChange(value);
  };

  return (
    <div className="color-popover" onClick={event => event.stopPropagation()}>
      <button
        aria-label={label}
        aria-haspopup="dialog"
        className="color-trigger"
        onClick={() => {
          setDraft(color.toUpperCase());
          setCustom(isHexColor(color) ? color : defaultPaperColor);
          panel.current?.showModal();
        }}
        style={{ '--picker-color': color || '#FFFFFF' } as CSSProperties}
        title={label}
        type="button"
      >
        <span className="color-trigger-dot" />
        <Icon name="palette" />
      </button>
      <dialog ref={panel} className="ink-palette" aria-label={label}
        onKeyDown={event => {
          event.stopPropagation();
          if (event.key === 'Enter' && event.target instanceof HTMLInputElement) {
            event.preventDefault();
            if (isHexColor(draft)) commit(draft);
          }
        }}
        onClick={event => { if (event.target === event.currentTarget) panel.current?.close(); }}>
        <div>
          <header>
            <strong>{label}</strong>
            <button type="button" aria-label={t('close')} onClick={() => panel.current?.close()}><Icon name="close" /></button>
          </header>
          <div className="ink-choices">
            {choices.map(choice => (
              <button type="button" aria-label={choice} aria-pressed={draft.toUpperCase() === choice}
                style={{ backgroundColor: choice }} key={choice} onClick={() => commit(choice)} />
            ))}
          </div>
          <div className="ink-custom">
            <input type="color" aria-label={t('color')} value={custom}
              onChange={event => { setCustom(event.target.value); setDraft(event.target.value.toUpperCase()); }} />
            <input type="text" aria-label="HEX" maxLength={7} placeholder="#RRGGBB"
              value={draft} onChange={event => {
                const value = event.target.value.toUpperCase();
                setDraft(value);
                if (isHexColor(value)) setCustom(value);
              }} />
            <button type="button" disabled={!isHexColor(draft)} onClick={() => commit(draft)}>{t('save')}</button>
          </div>
          {clearable && <button className="ink-clear" type="button" onClick={() => commit('')}>{t('clearColor')}</button>}
        </div>
      </dialog>
    </div>
  );
}
