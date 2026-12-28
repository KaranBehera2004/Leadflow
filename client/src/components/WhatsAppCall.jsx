import { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, CheckCheck, MessageCircle, Mic, MicOff, PhoneCall, PhoneOff, RefreshCw } from 'lucide-react';
import { api } from '../lib/api';
import { customerName } from '../lib/format';
import { showNumber } from './WhatsAppSend';
import { Avatar, Button, Modal, Notice, Select, cx } from './ui';

// A WhatsApp voice call to a customer, spoken from this browser through the business's connected
// JustConnect WhatsApp number (24 Dec 2026; server routes/whatsapp.js): the phone buttons open this
// instead of the computer's own dialer. As in the WhatsApp app's call screen, the browser's audio offer
// (WebRTC) goes to WhatsApp, and the customer's answer comes back with the call's progress.
// WhatsApp lets a business call only a customer who allowed it: when they have not, this window sends
// WhatsApp's request with an Allow button (only within 24 hours of their last message), watches for
// the Allow, then calls. The call is kept in the WhatsApp app's chat and Call logs, and on the lead.
// kind: 'lead' or 'customer'; id: that record; to: the number pressed (one saved on the customer).

const ENDED = ['rejected', 'declined', 'missed', 'ended', 'failed'];
const LIVE = ['starting', 'calling', 'ringing', 'connected'];
const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
const requestId = () => (globalThis.crypto?.randomUUID?.() || `${Date.now()}${Math.random()}${Math.random()}`).replace(/[^A-Za-z0-9]/g, '').slice(0, 40);

/** What went wrong, in words: the microphone, or the server's own message. */
const failure = (reason, fallback) => {
  if (['NotAllowedError', 'SecurityError'].includes(reason?.name)) return 'Allow the microphone for this site in your browser (the lock icon in the address bar), then try again.';
  if (reason?.name === 'NotFoundError') return 'No microphone was found. Connect one and try again.';
  return reason?.message || fallback;
};

/** The audio offer once the browser has gathered its network routes (WhatsApp takes no later ones). */
async function gathered(connection) {
  await new Promise((resolve) => {
    if (connection.iceGatheringState === 'complete') { resolve(); return; }
    const done = () => {
      if (connection.iceGatheringState !== 'complete') return;
      connection.removeEventListener('icegatheringstatechange', done);
      resolve();
    };
    connection.addEventListener('icegatheringstatechange', done);
    window.setTimeout(resolve, 2500);
  });
  return connection.localDescription?.sdp || '';
}

/** Seconds since the call connected, ticking. */
function useTimer(since) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!since) { setSeconds(0); return undefined; }
    const tick = () => setSeconds(Math.max(0, Math.round((Date.now() - since) / 1000)));
    tick();
    const timer = window.setInterval(tick, 500);
    return () => window.clearInterval(timer);
  }, [since]);
  return seconds;
}

export default function WhatsAppCall({ kind = 'lead', id, customer, to: pressed = '', onClose, onEnded, onWhatsApp, onLog }) {
  const name = customerName(customer);
  // "Ravi has not allowed calls yet": the contact's first name, else the business's name.
  const first = customer?.contactName?.trim() ? customer.contactName.trim().split(/\s+/)[0] : name;
  const [phase, setPhase] = useState('checking'); // checking · error · permission · starting · calling · ringing · connected · ended
  const [setup, setSetup] = useState(null);
  const [to, setTo] = useState(pressed);
  const [problem, setProblem] = useState('');
  const [requested, setRequested] = useState(false);
  const [busy, setBusy] = useState(false);
  const [ended, setEnded] = useState('');
  const [failed, setFailed] = useState(false);
  const [talk, setTalk] = useState(0);
  const [since, setSince] = useState(0);
  const [muted, setMuted] = useState(false);
  const [recorded, setRecorded] = useState('');
  const seconds = useTimer(since);

  const peer = useRef(null);
  const mic = useRef(null);
  const speaker = useRef(null);
  const call = useRef(null); // { id, key, to }
  const answered = useRef(false);
  const finished = useRef(false);
  const started = useRef(false);
  const polling = useRef(false);
  const sinceRef = useRef(0);
  const endedRef = useRef(onEnded);
  endedRef.current = onEnded;
  const talked = () => (sinceRef.current ? Math.max(1, Math.round((Date.now() - sinceRef.current) / 1000)) : 0);

  const stop = useCallback(() => {
    mic.current?.getTracks().forEach((track) => track.stop());
    mic.current = null;
    peer.current?.close();
    peer.current = null;
  }, []);

  // Ends the call once: the server hangs up with WhatsApp and notes the call. The window stays with
  // a summary, so the person can call again or log what was said.
  const finish = useCallback(async (message, { problem: isProblem = false } = {}) => {
    if (finished.current) return;
    finished.current = true;
    setTalk(talked());
    stop();
    setEnded(message);
    setFailed(isProblem);
    setPhase('ended');
    const current = call.current;
    if (!current) return;
    try {
      const result = await api.whatsapp.call.end(kind, id, current.id, { key: current.key, to: current.to, talkedSeconds: talked() });
      endedRef.current?.(result);
    } catch {
      // WhatsApp's own end-of-call message still saves the call in the WhatsApp app.
    }
  }, [kind, id, stop]);
  const finishRef = useRef(finish);
  finishRef.current = finish;

  // The call's progress from WhatsApp: the customer's audio answer, ringing, answered, and the end.
  const apply = useCallback((state) => {
    if (state.recording) setRecorded(state.recording);
    if (state.answerSdp && !answered.current && peer.current) {
      answered.current = true;
      peer.current.setRemoteDescription({ type: 'answer', sdp: state.answerSdp })
        .catch(() => finishRef.current('The call audio could not connect. Try again.', { problem: true }));
    }
    if (state.status === 'ringing') setPhase((current) => (current === 'calling' ? 'ringing' : current));
    if (state.status === 'accepted' && !sinceRef.current) {
      sinceRef.current = Date.now();
      setSince(sinceRef.current);
      setPhase('connected');
    }
    if (!ENDED.includes(state.status)) return;
    if (state.status === 'rejected' || state.status === 'declined') finishRef.current(`${first} declined the call.`);
    else if (state.status === 'failed') finishRef.current(state.error ? `The call failed: ${state.error}` : 'The call failed. Try again.', { problem: true });
    else finishRef.current(sinceRef.current ? 'Call ended' : `${first} did not answer.`);
  }, [first]);

  const begin = useCallback(async (number) => {
    if (started.current) return;
    started.current = true;
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === 'undefined') throw new Error('This browser cannot make calls. Use the latest Chrome, Edge or Firefox.');
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
      mic.current = stream;
      const connection = new RTCPeerConnection();
      peer.current = connection;
      connection.ontrack = (event) => {
        const remote = event.streams[0] || new MediaStream([event.track]);
        if (speaker.current) {
          speaker.current.srcObject = remote;
          speaker.current.play().catch(() => {});
        }
      };
      connection.onconnectionstatechange = () => {
        if (connection.connectionState === 'failed') finishRef.current('The call audio could not connect. Check your internet and try again.', { problem: true });
      };
      stream.getTracks().forEach((track) => connection.addTrack(track, stream));
      await connection.setLocalDescription(await connection.createOffer());
      const sdp = await gathered(connection);
      if (finished.current) return;
      const result = await api.whatsapp.call.start(kind, id, { to: number, sdp });
      call.current = { id: result.call.id, key: result.key, to: result.to };
      if (finished.current) {
        // The window closed while the call was starting: it is hung up at once.
        api.whatsapp.call.end(kind, id, result.call.id, { key: result.key, to: result.to, talkedSeconds: 0 }, { keepalive: true }).catch(() => {});
        return;
      }
      setPhase((current) => (current === 'starting' ? 'calling' : current));
      apply(result.call);
    } catch (reason) {
      finishRef.current(failure(reason, 'The call could not start.'), { problem: true });
    }
  }, [kind, id, apply]);

  // Whether the customer allows calls on this number; when they do, the call starts at once.
  const check = useCallback(async (number, { quiet = false } = {}) => {
    if (!quiet) { setPhase('checking'); setProblem(''); }
    try {
      const next = await api.whatsapp.call.setup(kind, id, number || undefined);
      setSetup(next);
      setTo(next.to);
      if (next.permission.status !== 'no_permission' && next.permission.canCall) setPhase('starting');
      else if (!quiet) setPhase('permission');
      return next;
    } catch (reason) {
      if (!quiet) { setProblem(failure(reason, 'WhatsApp calling could not be checked. Try again.')); setPhase('error'); }
      return null;
    }
  }, [kind, id]);

  const checkedOnce = useRef(false);
  useEffect(() => {
    if (checkedOnce.current) return;
    checkedOnce.current = true;
    check(pressed);
  }, [check, pressed]);
  useEffect(() => { if (phase === 'starting') begin(to); }, [phase, begin, to]);

  // Follows the call every second while it rings, then every 2.5 seconds.
  useEffect(() => {
    if (!['calling', 'ringing', 'connected'].includes(phase)) return undefined;
    const timer = window.setInterval(() => {
      const current = call.current;
      if (!current || finished.current || polling.current) return;
      polling.current = true;
      api.whatsapp.call.follow(kind, id, current.id, current.key, current.to)
        .then((result) => { if (!finished.current) apply(result.call); })
        .catch(() => {})
        .finally(() => { polling.current = false; });
    }, phase === 'connected' ? 2500 : 1000);
    return () => window.clearInterval(timer);
  }, [phase, kind, id, apply]);

  // After a request, checks every 5 seconds whether the customer tapped Allow, then calls.
  useEffect(() => {
    if (phase !== 'permission' || !requested) return undefined;
    const timer = window.setInterval(() => { check(to, { quiet: true }); }, 5000);
    return () => window.clearInterval(timer);
  }, [phase, requested, check, to]);

  // Closing the tab during a call hangs up, so the customer is not left waiting.
  useEffect(() => {
    const leave = () => {
      const current = call.current;
      if (current && !finished.current) {
        finished.current = true;
        api.whatsapp.call.end(kind, id, current.id, { key: current.key, to: current.to, talkedSeconds: talked() }, { keepalive: true }).catch(() => {});
      }
      stop();
    };
    window.addEventListener('pagehide', leave);
    return () => { window.removeEventListener('pagehide', leave); leave(); };
  }, [kind, id, stop]);

  useEffect(() => { mic.current?.getAudioTracks().forEach((track) => { track.enabled = !muted; }); }, [muted]);

  const ask = async () => {
    setBusy(true);
    setProblem('');
    try {
      await api.whatsapp.call.ask(kind, id, { to, requestId: requestId() });
      setRequested(true);
    } catch (reason) {
      setProblem(failure(reason, 'The call request could not be sent.'));
    } finally {
      setBusy(false);
    }
  };
  const recheck = async () => {
    setBusy(true);
    setProblem('');
    const next = await check(to, { quiet: true });
    setBusy(false);
    if (!next) setProblem('Could not check. Try again.');
    else if (next.permission.status === 'no_permission' && !requested) setProblem(`${first} has not allowed calls yet.`);
  };
  const again = () => {
    finished.current = false;
    started.current = false;
    answered.current = false;
    sinceRef.current = 0;
    call.current = null;
    setSince(0);
    setTalk(0);
    setMuted(false);
    setRecorded('');
    setFailed(false);
    setEnded('');
    check(to);
  };
  const choose = (number) => {
    if (number === to) return;
    setRequested(false);
    setTo(number);
    check(number);
  };

  const live = LIVE.includes(phase);
  const permission = setup?.permission;
  const numbers = setup?.numbers || [];
  const from = setup?.from;
  const status = {
    checking: 'Checking WhatsApp…',
    error: 'Call not possible',
    permission: 'Ask before calling',
    starting: 'Starting the call…',
    calling: 'Calling on WhatsApp…',
    ringing: 'Ringing…',
    connected: clock(seconds),
  }[phase] || ''; // once ended, the summary below says how

  return (
    <Modal
      title="WhatsApp call"
      subtitle={from ? `From ${[from.name, showNumber(from.phone)].filter(Boolean).join(' · ')}` : 'Through your connected WhatsApp number'}
      onClose={live ? undefined : onClose}
      closeOnBackdrop={!live}
      size="sm"
      className="wcall"
    >
      <div className={cx('wcall-stage', `is-${phase}`)}>
        <span className="wcall-face"><Avatar name={name} size="lg" /></span>
        <h3>{name}</h3>
        <p className="wcall-number">{showNumber(to || pressed) || 'No number'}</p>
        {status && <p className="wcall-status" role="status" aria-live="polite">{status}</p>}
        {phase === 'connected' && recorded === 'asked' && (
          <span className="wcall-rec" title="WhatsApp is recording this call. Both people heard a short note about it at the start."><i aria-hidden="true" />Recording</span>
        )}
      </div>

      {numbers.length > 1 && !live && phase !== 'ended' && (
        <Select label="Number" value={to} onChange={(event) => choose(event.target.value)} disabled={busy || phase === 'checking'}
          options={numbers.map((item) => ({ value: item.number, label: `${showNumber(item.number)} · ${item.label}` }))} />
      )}

      {phase === 'error' && (
        <>
          <Notice tone="danger" title="This call cannot be made on WhatsApp">{problem}</Notice>
          {(to || pressed) && <p className="wcall-fallback">Need to reach them now? <a href={`tel:${to || pressed}`}>Call from your phone</a></p>}
        </>
      )}

      {phase === 'permission' && permission && (
        <div className="wcall-ask">
          {permission.status === 'no_permission' ? (
            <>
              <b>{first} has not allowed calls yet</b>
              <p>WhatsApp asks customers before a business can call them. Send a call request: when {first} taps <strong>Allow</strong>, you can call for 7 days.</p>
              {requested ? (
                <p className="wcall-ok"><CheckCircle2 size={16} />Request sent. This window calls {first} as soon as they tap Allow.</p>
              ) : !setup.windowOpen ? (
                <p className="wcall-warn">{first} has not messaged your WhatsApp number in the last 24 hours, so a call request cannot be sent now. Send a WhatsApp message or template first; when {first} replies, ask again.</p>
              ) : !permission.canRequest ? (
                <p className="wcall-warn">You asked recently. WhatsApp allows 1 call request a day and 2 a week.</p>
              ) : null}
              <div className="wcall-ask-actions">
                {!requested && setup.windowOpen && (
                  <Button variant="success" icon={PhoneCall} loading={busy} disabled={!permission.canRequest} onClick={ask}>Send call request</Button>
                )}
                {!requested && !setup.windowOpen && onWhatsApp && (
                  <Button variant="success" icon={MessageCircle} onClick={onWhatsApp}>Send WhatsApp message</Button>
                )}
                <Button variant="secondary" icon={RefreshCw} disabled={busy} onClick={recheck}>Check again</Button>
              </div>
            </>
          ) : (
            <>
              <b>Call limit reached</b>
              <p>{first} allows calls, but you reached today’s call limit for this customer. Try again tomorrow.</p>
            </>
          )}
          {problem && <p className="wcall-warn" role="alert">{problem}</p>}
        </div>
      )}

      {phase === 'ended' && (
        failed ? <Notice tone="danger" title="Call not completed">{ended}</Notice> : (
          <div className="wcall-summary" role="status">
            <CheckCircle2 size={18} />
            <div>
              <b>{ended}</b>
              <small>{talk > 0 ? `Talked ${clock(talk)}` : 'Not connected'}{kind === 'lead' ? ' · saved on the lead' : ''} and in the WhatsApp app’s Call logs</small>
              {recorded === 'asked' && talk > 0 && <small>Recorded by WhatsApp: the recording is in the WhatsApp app → Calls in about a minute.</small>}
            </div>
          </div>
        )
      )}

      <div className="wcall-controls">
        {live ? (
          <>
            <Button variant="secondary" icon={muted ? MicOff : Mic} onClick={() => setMuted((value) => !value)} aria-pressed={muted}>{muted ? 'Unmute' : 'Mute'}</Button>
            <Button variant="danger" icon={PhoneOff} onClick={() => finish('Call ended')}>End call</Button>
          </>
        ) : phase === 'ended' ? (
          <>
            <Button variant="success" icon={PhoneCall} onClick={again}>{failed ? 'Try again' : 'Call again'}</Button>
            {onLog && <Button variant="secondary" icon={CheckCheck} onClick={onLog}>Log &amp; plan next</Button>}
            <Button variant="secondary" onClick={onClose}>Close</Button>
          </>
        ) : phase === 'error' ? (
          <>
            <Button variant="secondary" icon={RefreshCw} onClick={() => check(to || pressed)}>Try again</Button>
            <Button variant="secondary" onClick={onClose}>Close</Button>
          </>
        ) : null}
      </div>
      <audio ref={speaker} autoPlay />
    </Modal>
  );
}
