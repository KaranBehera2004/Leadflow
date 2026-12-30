import { useEffect, useState } from 'react';
import { ListChecks } from 'lucide-react';
import { api } from '../lib/api';
import { useApp, useConfirm, useToast } from '../lib/context';
import { BANK_FIELDS, PAYMENT_FIELDS, bankInformationOf, bankProblems, cleanBank, readyTerms } from '../lib/payment';
import { Button, Input, Modal, TextArea, cx } from './ui';

// "Bank information" and "Terms & conditions" of a quotation: their fields and windows, shared by Quotation design
// (what every quotation says) and a quotation's own page.

/** Ready answers under a field: a click fills it in. */
function Choices({ options, value, onPick }) {
  return (
    <div className="bi-choices">
      {options.map((option) => (
        <button key={option} type="button" className={cx(option === value && 'on')} aria-pressed={option === value} onClick={() => onPick(option)}>{option}</button>
      ))}
    </div>
  );
}

/** Names and values, to read (lib/payment.js filledRows). inRow: side by side, each as wide as it needs. */
export function DetailList({ rows, inRow = false }) {
  return (
    <dl className={cx('bi-list', inRow ? 'in-row' : 'kv-grid')}>
      {rows.map(({ label, value, wide }) => <div className={cx('kv', wide && 'wide')} key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
    </dl>
  );
}

/** How the customer pays: { mode, terms, validity }. */
export function PaymentFields({ value, onChange }) {
  return (
    <div className="bi-fields">
      {PAYMENT_FIELDS.map(({ key, label, max, placeholder, choices, hint }) => (
        <div className="bi-field" key={key}>
          <Input label={label} value={value[key]} maxLength={max} placeholder={placeholder} onChange={(event) => onChange({ ...value, [key]: event.target.value })} />
          <Choices options={choices} value={value[key]} onPick={(choice) => onChange({ ...value, [key]: choice })} />
          {hint && <p className="field-hint">{hint}</p>}
        </div>
      ))}
    </div>
  );
}

/** The account customers pay into. A field that cannot be right says so once it is left, or at once with showProblems. */
function BankFields({ value, onChange, showProblems }) {
  const { business } = useApp();
  const [left, setLeft] = useState({});
  const problems = bankProblems(value);
  const owner = business.legalName || business.name;
  return (
    <div className="form-grid two bi-bank">
      {BANK_FIELDS.map(({ key, label, max, placeholder, code, choices, wide }) => {
        const ready = choices || (key === 'accountName' && !value[key] ? [owner] : null);
        return (
          <div className={cx('bi-field', wide && 'wide')} key={key}>
            <Input label={label} value={value[key]} maxLength={max} placeholder={key === 'accountName' ? `e.g. ${owner}` : placeholder} data-bank={key}
              inputClassName={code && 'mono'} autoComplete="off" spellCheck={false} error={(left[key] || showProblems) && problems[key]}
              onChange={(event) => onChange({ ...value, [key]: event.target.value })}
              onBlur={() => {
                onChange(cleanBank(value));
                // A moment later, so the line that appears does not move a button away from under a click.
                setTimeout(() => setLeft((current) => ({ ...current, [key]: true })), 200);
              }} />
            {ready && <Choices options={ready} value={value[key]} onPick={(choice) => onChange({ ...value, [key]: choice })} />}
          </div>
        );
      })}
    </div>
  );
}

/** Everything under "Bank information": { payment, bank, bankDetails }. */
export function BankInformationFields({ value, onChange, showProblems = false }) {
  const set = (patch) => onChange({ ...value, ...patch });
  return (
    <>
      <div className="form-section">
        <h3>How the customer pays</h3>
        <PaymentFields value={value.payment} onChange={(payment) => set({ payment })} />
      </div>
      <div className="form-section">
        <h3>Bank account</h3>
        <BankFields value={value.bank} onChange={(bank) => set({ bank })} showProblems={showProblems} />
        <TextArea label="Other details (optional)" rows={3} value={value.bankDetails} maxLength={2000} onChange={(event) => set({ bankDetails: event.target.value })}
          placeholder={'e.g. Cheques in the name of …\nSWIFT code for payments from abroad'} hint="Anything else about paying you. Shown under the account." />
      </div>
    </>
  );
}

/** Moves to the first field of the account that cannot be right. True when there is one. */
export function focusBankProblem(bank) {
  const [key] = Object.keys(bankProblems(bank));
  if (key) document.querySelector(`[data-bank="${key}"]`)?.focus();
  return Boolean(key);
}

/** The terms, with a ready set to start from. payment: how this customer (or every customer) pays. */
export function TermsField({ value, onChange, payment, hint }) {
  const { business } = useApp();
  const confirm = useConfirm();
  const ready = readyTerms({ payment, city: business.address?.city });
  const fill = async () => {
    if (value.trim() && !(await confirm({ title: 'Replace the terms?', message: 'The ready terms take the place of the ones written here.', confirmLabel: 'Replace' }))) return;
    onChange(ready);
  };
  return (
    <div className="bi-field">
      <TextArea rows={8} value={value} maxLength={4000} onChange={(event) => onChange(event.target.value)} aria-label="Terms and conditions" placeholder={'1. …\n2. …'} hint={hint} />
      <Button size="sm" variant="secondary" icon={ListChecks} disabled={value.trim() === ready} onClick={fill}>Use ready terms</Button>
    </div>
  );
}

/** Window for the Business Admin, opened from a quotation: what every quotation says. section: 'bank' or 'terms'. */
export function StandardDialog({ section, onClose }) {
  const { business, refreshWorkspace } = useApp();
  const toast = useToast();
  const [form, setForm] = useState(() => ({ ...bankInformationOf(business), quoteTerms: business.catalogSettings?.quoteTerms || '' }));
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const bank = section === 'bank';
  // With no account yet, that is what the window was opened for.
  const start = bank && !Object.values(form.bank).some(Boolean) ? 'accountName' : '';
  useEffect(() => { if (start) document.querySelector(`[data-bank="${start}"]`)?.focus(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const save = async () => {
    if (bank && focusBankProblem(form.bank)) { setChecked(true); return; }
    const { quoteTerms, ...information } = form;
    setBusy(true);
    try {
      await api.settings.update({ catalogSettings: bank ? information : { quoteTerms } });
      await refreshWorkspace();
      toast(bank ? 'Bank information saved for all quotations' : 'Terms saved for all quotations');
      onClose();
    } catch (err) {
      toast(err.message, 'error');
      setBusy(false);
    }
  };
  return (
    <Modal title={bank ? 'Bank information for all quotations' : 'Terms & conditions for all quotations'} subtitle="Quotations that are final already stay as they are." size="md" onClose={onClose} closeOnBackdrop={false}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={busy} onClick={save}>Save</Button></>}>
      {bank
        ? <BankInformationFields value={form} onChange={setForm} showProblems={checked} />
        : <TermsField value={form.quoteTerms} onChange={(quoteTerms) => setForm({ ...form, quoteTerms })} payment={form.payment} />}
    </Modal>
  );
}
