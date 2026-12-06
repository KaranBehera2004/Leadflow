import { useEffect, useState } from 'react';
import { Pencil, Plus, ShieldCheck, UserRoundCog, UsersRound } from 'lucide-react';
import { api } from '../lib/api';
import { useApp } from '../lib/context';
import { count, dateLong, inr, personName, relative } from '../lib/format';
import { ROLE_INFO, ROLE_LABELS } from '../lib/meta';
import { MemberModal } from '../components/MemberModal';
import { Avatar, Badge, Button, EmptyState, IconButton, Notice, PageHeader, Spinner, cx } from '../components/ui';

const ROLE_TONES = { business_admin: 'accent', admin: 'info', agent: 'neutral' };
const ROLE_ORDER = ['business_admin', 'admin', 'agent'];

export default function Team() {
  const { user, business, bumpData } = useApp();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(null);

  const load = () => api.users.list().then((result) => { setData(result); setError(''); }).catch((err) => setError(err.message));
  useEffect(() => { load(); }, []);

  if (error) return <><PageHeader title="Team" /><Notice tone="danger" title="The team could not load">{error}</Notice></>;
  if (!data) return <><PageHeader title="Team" /><Spinner /></>;

  const roles = data.manageableRoles || [];
  const active = data.users.filter((member) => member.isActive);
  const seatsLeft = Math.max((data.limit || 0) - active.length, 0);

  return (
    <div className="team-page">
      <PageHeader
        title="Team"
        subtitle={`${count(active.length)} active of ${count(data.limit)} seats · ${business.name}`}
        actions={roles.length > 0 && <Button icon={Plus} disabled={!seatsLeft} title={seatsLeft ? undefined : 'All seats are in use'} onClick={() => setEditing({ member: null })}>Add member</Button>}
      />

      <div className="role-cards">
        {ROLE_ORDER.map((role) => {
          const members = active.filter((member) => member.role === role);
          return (
            <div key={role} className="role-card">
              <div className="role-card-top">
                <span className={cx('role-icon', role)}>{role === 'agent' ? <UsersRound size={16} /> : role === 'admin' ? <UserRoundCog size={16} /> : <ShieldCheck size={16} />}</span>
                <strong>{ROLE_LABELS[role]}s</strong>
                <span className="role-count">{members.length}</span>
              </div>
              <p>{ROLE_INFO[role]}</p>
            </div>
          );
        })}
      </div>

      {!seatsLeft && roles.length > 0 && <Notice tone="warning" title="All seats are in use">Deactivate someone, or ask your Super Admin to raise the limit of {data.limit} users.</Notice>}

      {data.users.length ? (
        <div className="card card-flush table-card">
          <div className="table-scroll">
            <table className="data-table team-table">
              <thead>
                <tr><th>Member</th><th>Role</th><th>Mobile</th><th className="num">Open leads</th><th className="num">Open value</th><th className="num">Won</th><th>Last sign-in</th><th aria-label="Actions" /></tr>
              </thead>
              <tbody>
                {data.users.map((member) => {
                  const canChange = roles.includes(member.role);
                  return (
                    <tr key={member._id} className={cx(!member.isActive && 'inactive')}>
                      <td>
                        <span className="member-cell">
                          <Avatar name={personName(member)} />
                          <span>
                            <strong>{personName(member)}{member._id === user._id && <span className="muted"> (you)</span>}</strong>
                            <small>{member.email}</small>
                          </span>
                        </span>
                      </td>
                      <td>
                        <Badge tone={ROLE_TONES[member.role] || 'neutral'}>{ROLE_LABELS[member.role]}</Badge>
                        {!member.isActive && <Badge tone="danger" className="ml-1">Inactive</Badge>}
                      </td>
                      <td className="nowrap">{member.phone || <span className="muted">—</span>}</td>
                      <td className="num">{count(member.stats?.open)}</td>
                      <td className="num">{inr(member.stats?.openValue)}</td>
                      <td className="num">{member.stats?.won ? <>{inr(member.stats.wonValue)}<span className="muted"> · {member.stats.won}</span></> : <span className="muted">—</span>}</td>
                      <td className="muted nowrap" title={member.lastLoginAt ? dateLong(member.lastLoginAt) : undefined}>{member.lastLoginAt ? relative(member.lastLoginAt) : 'Never'}</td>
                      <td className="actions-cell">{canChange && <IconButton icon={Pencil} size="sm" label={`Edit ${member.firstName}`} onClick={() => setEditing({ member })} />}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : <div className="card"><EmptyState icon={UsersRound} title="No team members yet" /></div>}

      {roles.length === 1 && <p className="muted small">As an Admin you can add and edit Agents. The Business Admin manages Admins.</p>}

      {editing && (
        <MemberModal member={editing.member} roles={roles} selfId={user._id} onClose={() => setEditing(null)}
          onSaved={() => { load(); bumpData(); }} />
      )}
    </div>
  );
}
