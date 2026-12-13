import type { ReactNode } from 'react';
import { Icon } from '../../components/Icon';
import type { Language, Translate } from '../../localization';

export function AuthLayout({ children, language, onChangeLanguage, onOpenTour, t }: {
  children: ReactNode;
  language: Language;
  onChangeLanguage: (language: Language) => void;
  onOpenTour?: () => void;
  t: Translate;
}) {
  return (
    <main className="auth-page">
      <div className="auth-frame">
        <header className="auth-bar">
          <strong><img alt="" src="/assets/dumptether-mark.png" />DumpTether</strong>
          <div role="group" aria-label={t('language')}>
            {(['da', 'en'] as const).map((code) => (
              <button
                aria-label={code === 'da' ? 'Dansk' : 'English'}
                aria-pressed={language === code}
                key={code}
                lang={code}
                onClick={() => onChangeLanguage(code)}
                type="button"
              >{code.toUpperCase()}</button>
            ))}
          </div>
        </header>
        <div className="auth-sheet">
          <div className="auth-preview" aria-hidden="true">
            <div className="auth-sample">
              <strong>{t('sampleTask')}</strong>
              <span><i><Icon name="check" /></i><s>{t('sampleStay')}</s></span>
              <span><i />{t('sampleTravel')}</span>
              <span><i />{t('samplePack')}</span>
            </div>
          </div>
          <div className="auth-content">{children}</div>
        </div>
        {onOpenTour && (
          <button className="auth-tour" onClick={onOpenTour} type="button">
            <Icon name="help" />{t('tourOpen')}
          </button>
        )}
      </div>
    </main>
  );
}
