import { createContext, useCallback, useContext, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, XCircle } from 'lucide-react';
import { Button, Modal } from '../components/ui';

// The signed-in person, the platform branding and the business being worked in.
export const AppContext = createContext(null);
export const useApp = () => useContext(AppContext);

const ToastContext = createContext(() => {});
const TOAST_ICONS = { success: CheckCircle2, error: XCircle, info: Info };

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const push = useCallback((message, tone = 'success') => {
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((current) => [...current.slice(-3), { id, message, tone }]);
    setTimeout(() => setToasts((current) => current.filter((toast) => toast.id !== id)), tone === 'error' ? 6000 : 3800);
  }, []);
  return (
    <ToastContext.Provider value={push}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((toast) => {
          const Icon = TOAST_ICONS[toast.tone] || Info;
          return <div key={toast.id} className={`toast toast-${toast.tone}`}><Icon size={18} />{toast.message}</div>;
        })}
      </div>
    </ToastContext.Provider>
  );
}
export const useToast = () => useContext(ToastContext);

const ConfirmContext = createContext(async () => false);

// const ok = await confirm({ title, message, confirmLabel, danger })
export function ConfirmProvider({ children }) {
  const [dialog, setDialog] = useState(null);
  const confirm = useCallback((options) => new Promise((resolve) => setDialog({ ...options, resolve })), []);
  const close = (value) => {
    dialog?.resolve(value);
    setDialog(null);
  };
  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {dialog && (
        <Modal
          size="sm"
          title={dialog.title}
          onClose={() => close(false)}
          footer={(
            <>
              <Button variant="secondary" onClick={() => close(false)}>{dialog.cancelLabel || 'Cancel'}</Button>
              <Button variant={dialog.danger ? 'danger' : 'primary'} onClick={() => close(true)} data-autofocus>{dialog.confirmLabel || 'Confirm'}</Button>
            </>
          )}
        >
          <div className="confirm-body">
            {dialog.danger && <span className="confirm-icon"><AlertTriangle size={20} /></span>}
            <p>{dialog.message}</p>
          </div>
        </Modal>
      )}
    </ConfirmContext.Provider>
  );
}
export const useConfirm = () => useContext(ConfirmContext);
