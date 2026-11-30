import {
  Component,
  cloneElement,
  isValidElement,
  useId,
  useEffect,
  useState,
  type ReactNode,
  type ErrorInfo,
} from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import * as Dropdown from '@radix-ui/react-dropdown-menu';
import { X, DotsThree, WarningCircle } from '@phosphor-icons/react';
import { useT } from './store';

export function Modal({
  open,
  onOpenChange,
  title,
  description,
  children,
  wide = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: ReactNode;
  wide?: boolean;
}) {
  const t = useT();
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content className={`dialog-content ${wide ? 'dialog-wide' : ''}`}>
          <div className="dialog-heading">
            <Dialog.Title>{title}</Dialog.Title>
            <Dialog.Close className="icon-button" aria-label={t('关闭', 'Close')}>
              <X size={18} />
            </Dialog.Close>
          </div>
          {description ? (
            <Dialog.Description className="muted dialog-description">
              {description}
            </Dialog.Description>
          ) : (
            <Dialog.Description className="sr-only">{title}</Dialog.Description>
          )}
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
export type MenuAction = {
  label: string;
  onSelect: () => void;
  danger?: boolean;
  disabled?: boolean;
};
export function Menu({ actions, label }: { actions: MenuAction[]; label: string }) {
  return (
    <Dropdown.Root>
      <Dropdown.Trigger className="icon-button" aria-label={label}>
        <DotsThree size={20} />
      </Dropdown.Trigger>
      <Dropdown.Portal>
        <Dropdown.Content className="dropdown" sideOffset={5} align="end">
          {actions.map((action, i) => (
            <Dropdown.Item
              key={i}
              className={`dropdown-item ${action.danger ? 'danger' : ''}`}
              disabled={action.disabled}
              onSelect={action.onSelect}
            >
              {action.label}
            </Dropdown.Item>
          ))}
        </Dropdown.Content>
      </Dropdown.Portal>
    </Dropdown.Root>
  );
}
export function Field({ label, children }: { label: string; children: ReactNode }) {
  const id = useId();
  const control =
    isValidElement<{ id?: string }>(children) &&
    typeof children.type === 'string' &&
    ['input', 'textarea', 'select'].includes(children.type);
  return (
    <div className="field">
      {control ? <label htmlFor={id}>{label}</label> : <span>{label}</span>}
      {control ? cloneElement(children, { id }) : children}
    </div>
  );
}
export function Empty({
  icon,
  title,
  children,
}: {
  icon?: ReactNode;
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="empty-state">
      {icon}
      <strong>{title}</strong>
      {children && <p>{children}</p>}
    </div>
  );
}
export function Toasts() {
  const [toast, setToast] = useState<{ text: string; kind: string } | null>(null);
  useEffect(() => {
    const listener = (event: Event) => setToast((event as CustomEvent).detail);
    window.addEventListener('tabvo:notice', listener);
    return () => window.removeEventListener('tabvo:notice', listener);
  }, []);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(timer);
  }, [toast]);
  return (
    toast && (
      <div
        className={`toast ${toast.kind}`}
        role={toast.kind === 'error' ? 'alert' : 'status'}
        onClick={() => setToast(null)}
      >
        {toast.text}
      </div>
    )
  );
}
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: string | null }> {
  override state = { error: null as string | null };
  static getDerivedStateFromError(error: Error) {
    return { error: error.message };
  }
  override componentDidCatch(_error: Error, _info: ErrorInfo) {
    /* No remote reporting. */
  }
  override render() {
    return this.state.error ? (
      <div className="fatal" role="alert">
        <WarningCircle size={28} />
        <h2>Tabvo</h2>
        <p>{this.state.error}</p>
        <button onClick={() => location.reload()}>重新加载 / Reload</button>
      </div>
    ) : (
      this.props.children
    );
  }
}
