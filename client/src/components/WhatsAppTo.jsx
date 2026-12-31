import { useState } from 'react';
import { Hash, Search, UserRound, UsersRound } from 'lucide-react';
import { count, digitsOf, namesText, reachable, showNumber } from '../lib/format';
import { Avatar, Button, Input, Spinner, cx } from './ui';

// Who a WhatsApp message goes to (Send WhatsApp): the customer, someone of the team, or a number typed in. Each
// is a choice of its own, with its own contacts under it.

const TIES = { manager: ' · your manager', report: ' · in your team' };
const SEARCH_FROM = 7; // people in the team before a search box helps

function Contact({ name, photo, about, number, chosen, onChoose }) {
  const usable = reachable(number);
  return (
    <button type="button" role="radio" aria-checked={chosen} disabled={!usable} className={cx('wa-contact', chosen && 'active')} onClick={onChoose}>
      <Avatar name={name} photo={photo} size="sm" />
      <span className="wa-contact-who"><strong>{name}</strong><small>{about}</small></span>
      <span className="wa-contact-number">{usable ? showNumber(number) : 'No mobile number'}</span>
      <i className="wa-contact-mark" aria-hidden="true" />
    </button>
  );
}

// team: null while it loads. to: { who: 'customer' | 'team' | 'other', at (which of the customer's numbers), member (id), typed }.
export default function WhatsAppTo({ contact, numbers, team, teamError, onRetry, to, onChange, canManageTeam }) {
  const [query, setQuery] = useState('');
  const choices = [
    { value: 'customer', icon: UserRound, label: 'Customer', note: numbers.length ? `${count(numbers.length)} ${numbers.length === 1 ? 'number' : 'numbers'}` : 'No number saved' },
    { value: 'team', icon: UsersRound, label: 'Team member', note: team ? `${count(team.length)} ${team.length === 1 ? 'contact' : 'contacts'}` : 'Your colleagues' },
    { value: 'other', icon: Hash, label: 'Other number', note: 'Type it in' },
  ];
  const wanted = query.trim().toLowerCase();
  const wantedDigits = digitsOf(wanted);
  const found = (person) => !wanted || person._id === to.member || `${person.name} ${person.roleName}`.toLowerCase().includes(wanted)
    || (wantedDigits.length > 2 && digitsOf(person.phone).includes(wantedDigits));
  const people = (team || []).filter(found);
  const without = (team || []).filter((person) => !reachable(person.phone)).map((person) => person.name.split(' ')[0]);
  const typedOk = reachable(to.typed);

  return (
    <div className="wa-to">
      <span className="field-label" id="wa-to-label">Send to</span>
      <div className="wa-kinds" role="radiogroup" aria-labelledby="wa-to-label">
        {choices.map(({ value, icon: Icon, label, note }) => (
          <button key={value} type="button" role="radio" aria-checked={to.who === value} className={cx('wa-kind', to.who === value && 'active')} onClick={() => onChange({ who: value })}>
            <Icon size={18} aria-hidden="true" />
            <span><strong>{label}</strong><small>{note}</small></span>
          </button>
        ))}
      </div>

      {to.who === 'customer' && (numbers.length ? (
        <div className="wa-contacts" role="radiogroup" aria-label="Customer contacts">
          {numbers.map((item, index) => (
            <Contact key={item.number} name={contact} about={item.label} number={item.number} chosen={to.at === index} onChoose={() => onChange({ at: index })} />
          ))}
        </div>
      ) : <p className="wa-contacts-none">No number is saved for this customer. Choose <strong>Other number</strong>, or add one to the customer.</p>)}

      {to.who === 'team' && (teamError ? (
        <p className="wa-contacts-none">{teamError} <Button size="sm" variant="secondary" onClick={onRetry}>Try again</Button></p>
      ) : !team ? <Spinner inline label="Loading your team…" /> : !team.length ? (
        <p className="wa-contacts-none">Nobody else is in your team yet.</p>
      ) : (
        <>
          {team.length >= SEARCH_FROM && (
            <label className="search-box">
              <Search size={16} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Find a team member" aria-label="Find a team member" />
            </label>
          )}
          <div className="wa-contacts" role="radiogroup" aria-label="Team member contacts">
            {people.map((person) => (
              <Contact key={person._id} name={person.name} photo={person.photo} about={`${person.roleName}${TIES[person.tie] || ''}`} number={person.phone}
                chosen={to.member === person._id} onChoose={() => onChange({ member: person._id })} />
            ))}
            {!people.length && <p className="wa-contacts-none">Nobody in your team matches “{query.trim()}”.</p>}
          </div>
          {without.length > 0 && (
            <p className="field-hint">{namesText(without)} {without.length === 1 ? 'has' : 'have'} no mobile number yet. LeadFlow asks for it the next time they open it{canManageTeam ? ', or add it in Team' : ''}.</p>
          )}
        </>
      ))}

      {to.who === 'other' && (
        <Input label="Mobile number" required value={to.typed} onChange={(event) => onChange({ typed: event.target.value })} inputMode="tel" autoComplete="off" autoFocus
          placeholder="98765 43210" hint="10 digits for India, or the number with its country code (+…)."
          error={to.typed.trim() && !typedOk ? 'Enter 10 digits, or + and the country code.' : ''} />
      )}
    </div>
  );
}
