import { useEffect, useRef, type ReactNode } from 'react';
import { Icon, type IconName } from '../../components/Icon';
import { ModalFrame } from '../../components/ModalFrame';
import type { Translate } from '../../localization';

export interface PanelSection {
  key: string;
  label: string;
  icon: IconName;
  count?: number;
}

export function PanelNavigation({ sections, active, onSelect, label }: {
  sections: PanelSection[];
  active: string;
  onSelect: (key: string) => void;
  label: string;
}) {
  return (
    <nav className="panel-navigation" aria-label={label}>
      {sections.map((section) => (
        <button key={section.key} type="button" data-section={section.key}
          aria-current={active === section.key ? 'page' : undefined}
          onClick={(event) => {
            event.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' });
            onSelect(section.key);
          }}>
          <Icon name={section.icon} />
          {section.label}
          {Boolean(section.count) && <span className="nav-count">{section.count}</span>}
        </button>
      ))}
    </nav>
  );
}

export function PreferencesDialog({ kind, sections, active, onSelect, onClose, t, children }: {
  kind: 'settings' | 'account';
  sections: PanelSection[];
  active: string;
  onSelect: (key: string) => void;
  onClose: () => void;
  t: Translate;
  children: ReactNode;
}) {
  const panel = useRef<HTMLElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const current = sections.find((item) => item.key === active) ?? sections[0];

  useEffect(() => {
    const previous = document.activeElement;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeButton.current?.focus({ preventScroll: true });
    return () => {
      document.body.style.overflow = overflow;
      if (previous instanceof HTMLElement) previous.focus({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    content.current?.scrollTo(0, 0);
    panel.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [current.key]);

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (panel.current?.querySelector("dialog[open]")) return;
      const dialogs = document.querySelectorAll('[role="dialog"][aria-modal="true"]');
      if (event.defaultPrevented || event.isComposing || dialogs[dialogs.length - 1] !== panel.current) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
      if (event.key !== 'Tab') return;
      const controls = Array.from(panel.current.querySelectorAll<HTMLElement>(
        'button:enabled, input:enabled, select:enabled, textarea:enabled, a[href], summary',
      )).filter((node) => node.getClientRects().length);
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (document.activeElement === (event.shiftKey ? first : last)) {
        event.preventDefault();
        (event.shiftKey ? last : first)?.focus();
      }
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [onClose]);

  return (
    <ModalFrame className="dialog-backdrop preferences-backdrop" onClose={onClose}>
      <section ref={panel} className={`preferences-panel ${kind}-panel`} role="dialog"
        aria-modal="true" aria-labelledby={`${kind}-title`}>
        <header className="panel-title">
          <Icon name={kind === 'settings' ? 'settings' : 'user'} />
          <h2 id={`${kind}-title`}>{t(kind)}</h2>
          <button ref={closeButton} type="button" className="icon-button" aria-label={t('close')} onClick={onClose}>
            <Icon name="close" />
          </button>
        </header>
        <div className="panel-layout">
          {sections.length > 1 && (
            <PanelNavigation sections={sections} active={current.key} onSelect={onSelect} label={t(kind)} />
          )}
          <div className="panel-content" ref={content}>{children}</div>
        </div>
      </section>
    </ModalFrame>
  );
}
