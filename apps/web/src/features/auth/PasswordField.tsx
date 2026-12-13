import { useId, useState } from 'react';
import type { Translate } from '../../localization';

export function PasswordField({ label, value, onChange, current, help, t }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  current?: boolean;
  help?: string;
  t: Translate;
}) {
  const id = useId();
  const [visible, setVisible] = useState(false);
  return (
    <div className="password-field">
      <label htmlFor={id}>{label}</label>
      <div>
        <input
          aria-describedby={help ? id + '-help' : undefined}
          autoComplete={current ? 'current-password' : 'new-password'}
          id={id}
          minLength={8}
          onChange={(event) => onChange(event.target.value)}
          required
          type={visible ? 'text' : 'password'}
          value={value}
        />
        <button
          aria-controls={id}
          aria-label={[(visible ? t('hidePassword') : t('showPassword')), label].join(' ')}
          onClick={() => setVisible(!visible)}
          type="button"
        >{visible ? t('hidePassword') : t('showPassword')}</button>
      </div>
      {help && <small className="form-help" id={id + '-help'}>{help}</small>}
    </div>
  );
}
