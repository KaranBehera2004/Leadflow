import { useEffect, useRef, useState } from 'react';
import { ExternalLink, FileWarning, LoaderCircle } from 'lucide-react';
import { IconButton, cx } from './ui';

// A PDF the API makes, shown in the browser's own PDF viewer beside the form that changes it.
// `load` returns a Promise of the PDF Blob; whenever `version` changes the preview is made again
// after a short pause, so typing doesn't ask the server on every key. The last good PDF stays up
// while the next one is being made.
export default function PdfPreview({ load, version, delay = 450, title = 'Preview', note, actions }) {
  const [url, setUrl] = useState(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const latest = useRef(load);
  latest.current = load;
  const current = useRef(null);

  useEffect(() => {
    let cancelled = false;
    setBusy(true);
    const timer = setTimeout(async () => {
      try {
        const blob = await latest.current();
        if (cancelled) return;
        const next = URL.createObjectURL(blob);
        if (current.current) URL.revokeObjectURL(current.current);
        current.current = next;
        setUrl(next);
        setError('');
      } catch (err) {
        if (!cancelled) setError(err.message || 'The preview could not be made.');
      } finally {
        if (!cancelled) setBusy(false);
      }
    }, url ? delay : 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [version]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => () => { if (current.current) URL.revokeObjectURL(current.current); }, []);

  return (
    <section className="pdf-preview" aria-label={title}>
      <header className="pdf-head">
        <strong>{title}</strong>
        <span className={cx('pdf-state', busy && 'busy', error && 'bad')}>
          {busy ? <><LoaderCircle size={13} className="spin" />Updating…</> : error ? 'Not updated' : 'Up to date'}
        </span>
        <span className="pdf-actions">
          {actions}
          {url && <IconButton icon={ExternalLink} size="sm" label="Open the preview in a new tab" onClick={() => window.open(url, '_blank', 'noopener')} />}
        </span>
      </header>
      <div className="pdf-frame">
        {url && <iframe key={url} src={`${url}#toolbar=0&navpanes=0&view=FitH`} title={title} />}
        {!url && busy && <div className="pdf-empty"><LoaderCircle size={22} className="spin" /><span>Making the PDF…</span></div>}
        {error && (
          <div className={cx('pdf-error', url && 'over')} role="alert">
            <FileWarning size={18} />
            <span>{error}</span>
          </div>
        )}
      </div>
      {note && <p className="pdf-note">{note}</p>}
    </section>
  );
}
