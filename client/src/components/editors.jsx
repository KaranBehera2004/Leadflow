import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2, Trophy, X } from 'lucide-react';
import { STAGE_COLORS } from '../lib/meta';
import { Button, IconButton, Toggle, cx } from './ui';

export function ColorPicker({ value, options, onChange, label = 'Colour' }) {
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (event) => { if (!box.current?.contains(event.target)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  return (
    <div className="color-pick" ref={box}>
      <button type="button" className="color-dot" style={{ background: value }} aria-label={label} aria-expanded={open} onClick={() => setOpen((current) => !current)} />
      {open && (
        <div className="color-pop" role="listbox" aria-label={label}>
          {options.map((color) => (
            <button key={color} type="button" role="option" aria-selected={color === value} className={cx('color-dot', color === value && 'current')} style={{ background: color }}
              aria-label={color} onClick={() => { onChange(color); setOpen(false); }} />
          ))}
        </div>
      )}
    </div>
  );
}

export function StageEditor({ stages, onChange }) {
  const update = (index, patch) => onChange(stages.map((stage, position) => (position === index ? { ...stage, ...patch } : stage)));
  const move = (index, delta) => {
    const next = [...stages];
    const [stage] = next.splice(index, 1);
    next.splice(index + delta, 0, stage);
    onChange(next);
  };
  const add = () => {
    const wonIndex = stages.findIndex((stage) => stage.isWon);
    const fresh = { key: '', tmp: `${Date.now()}`, name: '', color: STAGE_COLORS[stages.length % STAGE_COLORS.length], isWon: false };
    const next = [...stages];
    next.splice(wonIndex === -1 ? next.length : wonIndex, 0, fresh);
    onChange(next);
  };
  return (
    <div className="stage-editor">
      {stages.map((stage, index) => (
        <div className={cx('stage-row', stage.isWon && 'is-won')} key={stage.key || stage.tmp || index}>
          <span className="stage-order">{index + 1}</span>
          <ColorPicker value={stage.color} options={STAGE_COLORS} onChange={(color) => update(index, { color })} label={`Colour of ${stage.name || 'stage'}`} />
          <input className="input" value={stage.name} placeholder="Stage name" onChange={(event) => update(index, { name: event.target.value })} aria-label={`Stage ${index + 1} name`} />
          <button type="button" className={cx('won-toggle', stage.isWon && 'on')} onClick={() => onChange(stages.map((item, position) => ({ ...item, isWon: position === index })))}
            aria-pressed={stage.isWon} title="Leads reaching this stage count as won orders">
            <Trophy size={14} />{stage.isWon ? 'Won stage' : 'Set as won'}
          </button>
          <div className="row-actions">
            <IconButton icon={ArrowUp} label="Move up" size="sm" disabled={index === 0} onClick={() => move(index, -1)} />
            <IconButton icon={ArrowDown} label="Move down" size="sm" disabled={index === stages.length - 1} onClick={() => move(index, 1)} />
            <IconButton icon={Trash2} label="Remove stage" size="sm" tone="danger" disabled={stages.length <= 2} onClick={() => onChange(stages.filter((_, position) => position !== index))} />
          </div>
        </div>
      ))}
      <Button variant="ghost" icon={Plus} onClick={add} disabled={stages.length >= 15}>Add stage</Button>
    </div>
  );
}

export function ListEditor({ values, onChange, placeholder = 'Add an option', max = 40 }) {
  const [draft, setDraft] = useState('');
  const add = () => {
    const value = draft.trim();
    if (!value || values.some((item) => item.toLowerCase() === value.toLowerCase()) || values.length >= max) return;
    onChange([...values, value]);
    setDraft('');
  };
  return (
    <div className="list-editor">
      <div className="chips">
        {values.map((value) => (
          <span className="chip" key={value}>
            {value}
            <button type="button" aria-label={`Remove ${value}`} onClick={() => onChange(values.filter((item) => item !== value))}><X size={12} /></button>
          </span>
        ))}
        {!values.length && <span className="muted">None yet.</span>}
      </div>
      <div className="list-add">
        <input className="input" value={draft} placeholder={placeholder} onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); add(); } }} />
        <Button variant="secondary" icon={Plus} onClick={add}>Add</Button>
      </div>
    </div>
  );
}

export function SwitchList({ items, values, onChange, disabled = false }) {
  return (
    <div className="switch-list">
      {items.map((item) => (
        <Toggle key={item.key} checked={Boolean(values?.[item.key])} disabled={disabled} label={item.label} description={item.description}
          onChange={(checked) => onChange({ ...values, [item.key]: checked })} />
      ))}
    </div>
  );
}

// Strips editor-only fields before stages go to the API.
export const stagesPayload = (stages) => stages.map(({ key, name, color, isWon }) => ({ key, name: name.trim(), color, isWon }));
