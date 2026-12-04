import {
  Component,
  cloneElement,
  isValidElement,
  useId,
  useEffect,
  type ReactNode,
  type ErrorInfo,
} from 'react';
import { X, Ellipsis, CircleAlert } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogClose,
} from '../components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from '../components/ui/dropdown-menu';
import { Button } from '../components/ui/button';
import { Label } from '../components/ui/label';
import { cn } from '../lib/utils';
import { toast } from 'sonner';
import { Toaster } from '../components/ui/sonner';
import { useT } from './store';

export function Modal({
  open,
  onOpenChange,
  onOpenChangeComplete,
  title,
  description,
  children,
  wide = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onOpenChangeComplete?: (open: boolean) => void;
  title: string;
  description?: string;
  children: ReactNode;
  wide?: boolean;
}) {
  const t = useT();
  return (
    <Dialog open={open} onOpenChange={onOpenChange} onOpenChangeComplete={onOpenChangeComplete}>
      <DialogContent
        showCloseButton={false}
        className={cn(
          'dialog-content flex max-h-[calc(100dvh-32px)] w-full transform-none flex-col gap-0 overflow-y-auto rounded-lg border border-border bg-card px-6 py-5 text-[13px] shadow-xl',
          wide ? 'sm:max-w-[680px]' : 'sm:max-w-[430px]',
        )}
      >
        <div className="dialog-heading">
          <DialogTitle className="text-[17px] font-semibold">{title}</DialogTitle>
          <DialogClose
            render={<Button variant="ghost" size="icon-sm" />}
            aria-label={t('关闭', 'Close')}
          >
            <X size={18} />
          </DialogClose>
        </div>
        {description ? (
          <DialogDescription className="muted dialog-description">{description}</DialogDescription>
        ) : (
          <DialogDescription className="sr-only">{title}</DialogDescription>
        )}
        {children}
      </DialogContent>
    </Dialog>
  );
}
export type MenuAction = {
  label: string;
  onSelect: () => void;
  icon?: ReactNode;
  selected?: boolean;
  danger?: boolean;
  disabled?: boolean;
};
export function Menu({
  actions,
  label,
  trigger,
  className,
  contentClassName,
}: {
  actions: MenuAction[];
  label: string;
  trigger?: ReactNode;
  className?: string;
  contentClassName?: string;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="ghost" size="icon-sm" className={cn('icon-button', className)} />}
        aria-label={label}
      >
        {trigger ?? <Ellipsis size={20} />}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        className={cn(
          'dropdown w-48 max-w-[calc(100vw-24px)] rounded-lg border border-border p-1.5',
          contentClassName,
        )}
        sideOffset={5}
        align="end"
      >
        {actions.map((action, i) => (
          <DropdownMenuItem
            key={i}
            className={`dropdown-item${action.danger ? ' danger' : ''}${action.selected ? ' selected' : ''}`}
            aria-current={action.selected ? 'true' : undefined}
            disabled={action.disabled}
            variant={action.danger ? 'destructive' : 'default'}
            onClick={action.onSelect}
          >
            {action.icon}
            <span>{action.label}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
export function Field({ label, children }: { label: string; children: ReactNode }) {
  const id = useId();
  const control = isValidElement<{ id?: string }>(children);
  const controlId = control ? (children.props.id ?? id) : id;
  return (
    <div className="field">
      {control ? <Label htmlFor={controlId}>{label}</Label> : <span>{label}</span>}
      {control ? cloneElement(children, { id: controlId }) : children}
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
  useEffect(() => {
    const listener = (event: Event) => {
      const detail = (event as CustomEvent<{ text: string; kind: string }>).detail;
      if (detail.kind === 'success') toast.success(detail.text);
      else toast.error(detail.text);
    };
    window.addEventListener('tabvo:notice', listener);
    return () => window.removeEventListener('tabvo:notice', listener);
  }, []);
  return <Toaster position="bottom-center" closeButton duration={6000} />;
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
        <CircleAlert size={28} />
        <h2>Tabvo</h2>
        <p>{this.state.error}</p>
        <Button onClick={() => location.reload()}>重新加载 / Reload</Button>
      </div>
    ) : (
      this.props.children
    );
  }
}
