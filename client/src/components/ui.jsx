import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Inbox, Loader2, MoreHorizontal, X } from 'lucide-react';
import { photoUrl } from '../lib/api';
import { hexToRgba, initials as toInitials } from '../lib/format';

export const cx = (...names) => names.filter(Boolean).join(' ');

export function Button({ variant = 'primary', size = 'md', icon: Icon, iconRight: IconRight, loading = false, block = false, className = '', children, type = 'button', ...props }) {
  return (
    <button type={type} className={cx('btn', `btn-${variant}`, `btn-${size}`, block && 'btn-block', className)} {...props} disabled={loading || props.disabled}>
      {loading ? <Loader2 className="spin" size={size === 'sm' ? 14 : 16} /> : Icon ? <Icon size={size === 'sm' ? 14 : 16} strokeWidth={2.2} /> : null}
      {children !== undefined && children !== null && children !== false && <span>{children}</span>}
      {IconRight && <IconRight size={size === 'sm' ? 14 : 16} />}
    </button>
  );
}

export function IconButton({ icon: Icon, label, size = 'md', className = '', tone, ...props }) {
  return (
    <button type="button" className={cx('icon-btn', `icon-btn-${size}`, tone && `icon-btn-${tone}`, className)} aria-label={label} title={label} {...props}>
      <Icon size={size === 'sm' ? 15 : 17} />
    </button>
  );
}

export function Field({ label, hint, error, required, htmlFor, className, children }) {
  return (
    <div className={cx('field', className)}>
      {label && <label className="field-label" htmlFor={htmlFor}>{label}{required && <span className="req" aria-hidden="true">*</span>}</label>}
      {children}
      {error ? <p className="field-error">{error}</p> : hint ? <p className="field-hint">{hint}</p> : null}
    </div>
  );
}

export function Input({ label, hint, error, required, prefix, suffix, className, inputClassName, value, ...props }) {
  const id = useId();
  return (
    <Field label={label} hint={hint} error={error} required={required} htmlFor={id} className={className}>
      <div className={cx('input-wrap', error && 'has-error')}>
        {prefix && <span className="input-affix">{prefix}</span>}
        <input id={id} className={cx('input', inputClassName)} required={required} value={value ?? ''} {...props} />
        {suffix && <span className="input-affix">{suffix}</span>}
      </div>
    </Field>
  );
}

export function TextArea({ label, hint, error, required, className, value, rows = 3, ...props }) {
  const id = useId();
  return (
    <Field label={label} hint={hint} error={error} required={required} htmlFor={id} className={className}>
      <textarea id={id} className={cx('input', 'textarea', error && 'has-error')} rows={rows} value={value ?? ''} {...props} />
    </Field>
  );
}

// Options may carry a `group`: those in a row with the same group show under its heading.
export function Select({ label, hint, error, required, options = [], placeholder, className, value, ...props }) {
  const id = useId();
  const normalized = options.map((option) => (typeof option === 'string' ? { value: option, label: option } : option));
  const option = (item) => <option key={item.value} value={item.value} disabled={item.disabled}>{item.label}</option>;
  const runs = normalized.reduce((list, item) => {
    const last = list.at(-1);
    if (last && last.group === (item.group || '')) last.items.push(item);
    else list.push({ group: item.group || '', items: [item] });
    return list;
  }, []);
  return (
    <Field label={label} hint={hint} error={error} required={required} htmlFor={id} className={className}>
      <div className="select-wrap">
        <select id={id} className={cx('input', 'select', error && 'has-error')} value={value ?? ''} {...props}>
          {placeholder !== undefined && <option value="">{placeholder}</option>}
          {runs.map((run, index) => (run.group
            ? <optgroup key={`${run.group}-${index}`} label={run.group}>{run.items.map(option)}</optgroup>
            : run.items.map(option)))}
        </select>
        <ChevronDown size={16} className="select-caret" aria-hidden="true" />
      </div>
    </Field>
  );
}

// A whole row that switches on and off, with an optional description.
export function Toggle({ checked, onChange, label, description, disabled = false, compact = false }) {
  return (
    <button type="button" role="switch" aria-checked={Boolean(checked)} disabled={disabled} className={cx('toggle-row', compact && 'compact', checked && 'is-on')} onClick={() => onChange(!checked)}>
      {(label || description) && (
        <span className="toggle-text">
          {label && <strong>{label}</strong>}
          {description && <small>{description}</small>}
        </span>
      )}
      <span className={cx('switch', checked && 'on')} aria-hidden="true"><span /></span>
    </button>
  );
}

export function Badge({ tone = 'neutral', dot = false, children, className, title }) {
  return <span className={cx('badge', `badge-${tone}`, className)} title={title}>{dot && <i className="badge-dot" />}{children}</span>;
}

export function StagePill({ stage, size = 'md' }) {
  if (!stage) return null;
  return (
    <span className={cx('stage-pill', size === 'sm' && 'stage-pill-sm')} style={{ background: hexToRgba(stage.color, 0.11), borderColor: hexToRgba(stage.color, 0.28) }}>
      <i style={{ background: stage.color }} />
      {stage.name}
    </span>
  );
}

const STATUS = { open: ['info', 'Open'], won: ['success', 'Won'], lost: ['danger', 'Lost'] };
export function StatusBadge({ status }) {
  const [tone, label] = STATUS[status] || STATUS.open;
  return <Badge tone={tone} dot>{label}</Badge>;
}

const PRIORITY = { hot: ['danger', 'Hot'], warm: ['warning', 'Warm'], cold: ['info', 'Cold'] };
export function PriorityBadge({ priority }) {
  const [tone, label] = PRIORITY[priority] || PRIORITY.warm;
  return <Badge tone={tone} className="badge-priority">{label}</Badge>;
}

const AVATAR_TONES = ['#2563eb', '#7c3aed', '#0f766e', '#c2410c', '#be185d', '#4338ca', '#15803d', '#0369a1'];
const loadedPhotos = new Set(); // these show at once the next time, without the initials first

// A person: their profile photo, or their initials while it loads and when they have none.
export function Avatar({ name = '', photo = '', size = 'md', className }) {
  const [, setLoaded] = useState('');
  const [missing, setMissing] = useState('');
  const hash = [...name].reduce((total, char) => total + char.charCodeAt(0), 0);
  const color = AVATAR_TONES[hash % AVATAR_TONES.length];
  const wanted = Boolean(photo) && missing !== photo;
  const ready = wanted && loadedPhotos.has(photo);
  return (
    <span className={cx('avatar', `avatar-${size}`, className)} style={{ '--avatar': color }} title={name}>
      {!ready && toInitials(name)}
      {wanted && <img className={cx(ready && 'ready')} src={photoUrl(photo)} alt={name} onLoad={() => { loadedPhotos.add(photo); setLoaded(photo); }} onError={() => setMissing(photo)} />}
    </span>
  );
}

export function Spinner({ label = 'Loading…', inline = false }) {
  return <div className={cx('spinner', inline && 'spinner-inline')} role="status"><Loader2 className="spin" size={inline ? 16 : 22} /><span>{label}</span></div>;
}

export function EmptyState({ icon: Icon = Inbox, title, text, action, compact = false }) {
  return (
    <div className={cx('empty', compact && 'empty-compact')}>
      <div className="empty-icon"><Icon size={compact ? 18 : 22} /></div>
      <h3>{title}</h3>
      {text && <p>{text}</p>}
      {action && <div className="empty-action">{action}</div>}
    </div>
  );
}

export function PageHeader({ title, subtitle, actions, children }) {
  return (
    <header className="page-head">
      <div className="page-head-text">
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
        {children}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </header>
  );
}

export function Card({ title, subtitle, actions, children, className, flush = false, as: Tag = 'section' }) {
  return (
    <Tag className={cx('card', flush && 'card-flush', className)}>
      {(title || actions) && (
        <div className="card-head">
          <div>
            {title && <h2>{title}</h2>}
            {subtitle && <p>{subtitle}</p>}
          </div>
          {actions && <div className="card-actions">{actions}</div>}
        </div>
      )}
      {children}
    </Tag>
  );
}

export function Tabs({ tabs, value, onChange, className }) {
  return (
    <div className={cx('tabs', className)} role="tablist">
      {tabs.filter(Boolean).map((tab) => (
        <button key={tab.id} type="button" role="tab" aria-selected={value === tab.id} className={cx('tab', value === tab.id && 'active')} onClick={() => onChange(tab.id)}>
          {tab.icon && <tab.icon size={15} />}
          {tab.label}
          {tab.count !== undefined && <span className="tab-count">{tab.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function Segmented({ options, value, onChange, size = 'md', className }) {
  return (
    <div className={cx('segmented', `segmented-${size}`, className)} role="radiogroup">
      {options.map((option) => {
        const item = typeof option === 'string' ? { value: option, label: option } : option;
        return (
          <button key={item.value} type="button" role="radio" aria-checked={value === item.value} className={cx(value === item.value && 'active')} onClick={() => onChange(item.value)}>
            {item.icon && <item.icon size={14} />}
            {item.label}
            {item.count !== undefined && <span className="seg-count">{item.count}</span>}
          </button>
        );
      })}
    </div>
  );
}

// Open modals and drawers, newest last. Escape closes only the top one.
const layers = [];

function useEscape(onClose) {
  const latest = useRef(onClose);
  latest.current = onClose;
  useEffect(() => {
    const token = {};
    layers.push(token);
    const handle = (event) => { if (event.key === 'Escape' && layers[layers.length - 1] === token) latest.current?.(); };
    document.addEventListener('keydown', handle);
    return () => {
      document.removeEventListener('keydown', handle);
      layers.splice(layers.indexOf(token), 1);
    };
  }, []);
}

function useBodyLock() {
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = previous; };
  }, []);
}

function useInitialFocus(ref) {
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const target = node.querySelector('[data-autofocus]') || node.querySelector('input:not([type=hidden]):not([type=file]):not([disabled]), textarea, select');
    (target || node).focus({ preventScroll: true });
  }, [ref]);
}

/** After a refused Save: the cursor goes to the first box that says what is wrong, so it is also in view. */
export const showFirstError = () => requestAnimationFrame(() => document.querySelector('.modal .has-error input')?.focus());

export function Modal({ title, subtitle, onClose, size = 'md', footer, children, className, bodyClassName, closeOnBackdrop = true, header }) {
  const panel = useRef(null);
  useEscape(onClose);
  useBodyLock();
  useInitialFocus(panel);
  return createPortal(
    <div className="overlay" role="presentation" onMouseDown={(event) => { if (closeOnBackdrop && event.target === event.currentTarget) onClose?.(); }}>
      <div className={cx('modal', `modal-${size}`, className)} role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : undefined} ref={panel} tabIndex={-1}>
        {header || (
          <div className="modal-head">
            <div>
              {title && <h2>{title}</h2>}
              {subtitle && <p>{subtitle}</p>}
            </div>
            {onClose && <IconButton icon={X} label="Close" onClick={onClose} />}
          </div>
        )}
        <div className={cx('modal-body', bodyClassName)}>{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

export function Drawer({ onClose, width = 720, header, footer, children, label }) {
  const panel = useRef(null);
  useEscape(onClose);
  useBodyLock();
  useInitialFocus(panel);
  return createPortal(
    <div className="overlay overlay-drawer" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose?.(); }}>
      <aside className="drawer" role="dialog" aria-modal="true" aria-label={label} ref={panel} tabIndex={-1} style={{ '--drawer-w': `${width}px` }}>
        {header}
        <div className="drawer-body">{children}</div>
        {footer && <div className="drawer-foot">{footer}</div>}
      </aside>
    </div>,
    document.body,
  );
}

// Dropdown menu, drawn in a portal so tables and cards never clip it.
export function Menu({ items, label = 'More actions', icon = MoreHorizontal, align = 'right', trigger, size = 'md' }) {
  const [rect, setRect] = useState(null);
  const button = useRef(null);
  const list = useRef(null);
  const close = () => setRect(null);
  const toggle = (event) => {
    event?.stopPropagation();
    setRect((current) => (current ? null : button.current.getBoundingClientRect()));
  };
  useEffect(() => {
    if (!rect) return undefined;
    const outside = (event) => { if (!list.current?.contains(event.target) && !button.current?.contains(event.target)) close(); };
    const key = (event) => { if (event.key === 'Escape') close(); };
    document.addEventListener('mousedown', outside);
    document.addEventListener('keydown', key);
    window.addEventListener('resize', close);
    window.addEventListener('scroll', close, true);
    return () => {
      document.removeEventListener('mousedown', outside);
      document.removeEventListener('keydown', key);
      window.removeEventListener('resize', close);
      window.removeEventListener('scroll', close, true);
    };
  }, [rect]);
  const [position, setPosition] = useState({});
  useLayoutEffect(() => {
    if (!rect || !list.current) return;
    const height = list.current.offsetHeight;
    const width = list.current.offsetWidth;
    const below = rect.bottom + 6 + height < window.innerHeight;
    setPosition({
      top: below ? rect.bottom + 6 : Math.max(8, rect.top - height - 6),
      left: Math.min(Math.max(8, align === 'right' ? rect.right - width : rect.left), window.innerWidth - width - 8),
    });
  }, [rect, align]);
  return (
    <>
      <span ref={button} className="menu-anchor">
        {trigger ? trigger({ open: Boolean(rect), toggle }) : <IconButton icon={icon} label={label} size={size} onClick={toggle} aria-expanded={Boolean(rect)} />}
      </span>
      {rect && createPortal(
        <div className="menu-list" role="menu" ref={list} style={{ top: position.top ?? rect.bottom + 6, left: position.left ?? rect.left, visibility: position.top === undefined ? 'hidden' : 'visible' }}>
          {items.filter(Boolean).map((item, index) => (item.divider
            ? <div key={`d${index}`} className="menu-divider" />
            : (
              <button key={item.label} type="button" role="menuitem" className={cx('menu-item', item.danger && 'danger')} disabled={item.disabled}
                onClick={(event) => { event.stopPropagation(); close(); item.onClick?.(); }}>
                {item.icon && <item.icon size={15} />}
                <span>{item.label}</span>
              </button>
            )))}
        </div>,
        document.body,
      )}
    </>
  );
}

export function KeyValue({ label, children, mono = false }) {
  return (
    <div className="kv">
      <dt>{label}</dt>
      <dd className={cx(mono && 'mono')}>{children || <span className="muted">—</span>}</dd>
    </div>
  );
}

export function Notice({ tone = 'info', icon: Icon, title, children, action, className }) {
  return (
    <div className={cx('notice', `notice-${tone}`, className)} role={tone === 'danger' ? 'alert' : 'note'}>
      {Icon && <Icon size={18} className="notice-icon" />}
      <div className="notice-text">
        {title && <strong>{title}</strong>}
        {children && <div>{children}</div>}
      </div>
      {action && <div className="notice-action">{action}</div>}
    </div>
  );
}
