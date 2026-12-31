import { useEffect, useState } from 'react';
import { Pencil, Plus, ShieldCheck, Trash2, UserRoundCog, UsersRound } from 'lucide-react';
import { api } from '../lib/api';
import { useApp } from '../lib/context';
import { count, dateLong, inr, personName, relative, showNumber } from '../lib/format';
import { ROLE_INFO, ROLE_LABELS } from '../lib/meta';
import { DeleteMemberModal, MemberModal } from '../components/MemberModal';
import { Avatar, Badge, Button, EmptyState, IconButton, Notice, PageHeader, Spinner, cx } from '../components/ui';

const ROLE_TONES = { business_admin: 'accent', operational_manager: 'info', admin: 'info', agent: 'neutral' };
const ROLE_ORDER = ['business_admin', 'operational_manager', 'agent'];

export default function Team() {
  const { user, business, permissions, bumpData } = useApp();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [managerFilter, setManagerFilter] = useState('');

  const load = () => api.users.list().then((result) => { setData(result); setError(''); }).catch((err) => setError(err.message));
  useEffect(() => { load(); }, []);

  if (error) return <><PageHeader title="Team" /><Notice tone="danger" title="The team could not load">{error}</Notice></>;
  if (!data) return <><PageHeader title="Team" /><Spinner /></>;

  const roles = data.manageableRoles || [];
  const active = data.users.filter((member) => member.isActive);
  const seatsLeft = Math.max((data.limit || 0) - (data.activeCount ?? active.length), 0);
  const managers = data.managers || [];
  const activeAdmins = active.filter((member) => member.role === 'business_admin').length;
  const isLastAdmin = (member) => member.role === 'business_admin' && member.isActive && activeAdmins <= 1;
  const visible = data.users.filter((member) => !managerFilter || member._id === managerFilter || String(member.reportsTo?._id || member.reportsTo) === managerFilter);

  return (
    <div className="team-page">
      <PageHeader
        title="Team"
        subtitle={user.role === 'operational_manager' ? `${count(active.length)} active in your team · ${seatsLeft} business seats available` : `${count(active.length)} active of ${count(data.limit)} seats · ${business.name}`}
        actions={roles.length > 0 && <div className="row-gap">
          {permissions.isOwner && <Button variant="secondary" icon={UsersRound} onClick={() => setEditing({ member: null, mode: 'existing' })}>Add existing agent</Button>}
          <Button icon={Plus} disabled={!seatsLeft && !permissions.isOwner} title={seatsLeft ? undefined : 'All seats are in use; existing agents can still be assigned'} onClick={() => setEditing({ member: null })}>Add member</Button>
        </div>}
      />

      <div className="role-cards">
        {[...ROLE_ORDER, ...(data.users.some((member) => member.role === 'admin') ? ['admin'] : [])].map((role) => {
          const members = active.filter((member) => member.role === role);
          return (
            <div key={role} className="role-card">
              <div className="role-card-top">
                <span className={cx('role-icon', role)}>{role === 'agent' ? <UsersRound size={16} /> : ['admin', 'operational_manager'].includes(role) ? <UserRoundCog size={16} /> : <ShieldCheck size={16} />}</span>
                <strong>{role === 'agent' ? 'Agents / Employees' : `${ROLE_LABELS[role]}s`}</strong>
                <span className="role-count">{members.length}</span>
              </div>
              <p>{ROLE_INFO[role]}</p>
            </div>
          );
        })}
      </div>

      {managers.length > 0 && <section className="manager-teams" aria-label="Operational teams">
        {managers.map((manager) => {
          const reports = data.users.filter((member) => String(member.reportsTo?._id || member.reportsTo) === manager._id);
          return <div className="card manager-team" key={manager._id}>
            <div className="member-cell"><Avatar name={personName(manager)} photo={manager.photo} /><span><strong>{personName(manager)}</strong><small>Operational Manager · {reports.filter((member) => member.isActive).length} active members</small></span></div>
            <div className="manager-team-actions"><Button variant="ghost" size="sm" onClick={() => setManagerFilter(managerFilter === manager._id ? '' : manager._id)}>{managerFilter === manager._id ? 'Show all' : 'View team'}</Button>
              {roles.includes('agent') && <Button variant="secondary" size="sm" icon={Plus} disabled={!seatsLeft && !permissions.isOwner} onClick={() => setEditing({ member: null, reportsTo: manager._id })}>Add member</Button>}</div>
          </div>;
        })}
      </section>}

      {!seatsLeft && roles.length > 0 && <Notice tone="warning" title="All seats are in use">Deactivate someone, or ask your Super Admin to raise the limit of {data.limit} users.</Notice>}

      {data.users.length ? (
        <div className="card card-flush table-card">
          <div className="table-scroll">
            <table className="data-table team-table">
              <thead>
                <tr><th>Member</th><th>Role / Reports to</th><th>Mobile</th><th className="num">Open leads</th><th className="num">Open value</th><th className="num">Won</th><th>Last sign-in</th><th aria-label="Actions" /></tr>
              </thead>
              <tbody>
                {visible.map((member) => {
                  const canChange = roles.includes(member.role) && (user.role !== 'operational_manager' || String(member.reportsTo) === user._id);
                  const lastAdmin = isLastAdmin(member);
                  return (
                    <tr key={member._id} className={cx(!member.isActive && 'inactive')}>
                      <td>
                        <span className="member-cell">
                          <Avatar name={personName(member)} photo={member.photo} />
                          <span>
                            <strong>{personName(member)}{member._id === user._id && <span className="muted"> (you)</span>}</strong>
                            <small>{member.email}</small>
                          </span>
                        </span>
                      </td>
                      <td>
                        <Badge tone={ROLE_TONES[member.role] || 'neutral'}>{ROLE_LABELS[member.role]}</Badge>
                        {member.role === 'agent' && <small className="reporting-label">{personName(managers.find((manager) => manager._id === String(member.reportsTo?._id || member.reportsTo))) || 'Manager not assigned'}</small>}
                        {!member.isActive && <Badge tone="danger" className="ml-1">Inactive</Badge>}
                      </td>
                      <td className="nowrap">{member.phone ? showNumber(member.phone) || member.phone
                        : canChange && member.isActive ? <button type="button" className="link-btn" onClick={() => setEditing({ member })}>Add number</button> : <span className="muted">—</span>}</td>
                      <td className="num">{count(member.stats?.open)}</td>
                      <td className="num">{inr(member.stats?.openValue)}</td>
                      <td className="num">{member.stats?.won ? <>{inr(member.stats.wonValue)}<span className="muted"> · {member.stats.won}</span></> : <span className="muted">—</span>}</td>
                      <td className="muted nowrap" title={member.lastLoginAt ? dateLong(member.lastLoginAt) : undefined}>{member.lastLoginAt ? relative(member.lastLoginAt) : 'Never'}</td>
                      <td className="actions-cell">{canChange && <span className="row-actions">
                        <IconButton icon={Pencil} size="sm" label={`Edit ${member.firstName}`} onClick={() => setEditing({ member })} />
                        {member._id !== user._id && <IconButton icon={Trash2} size="sm" tone="danger" disabled={lastAdmin}
                          label={lastAdmin ? 'The only active Business Admin cannot be deleted. Add another one first.' : `Delete ${member.firstName}`} onClick={() => setDeleting(member)} />}
                      </span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : <div className="card"><EmptyState icon={UsersRound} title="No team members yet" /></div>}

      {roles.length === 1 && <p className="muted small">You can add and edit your Agents / Employees. The Business Admin manages Operational Managers.</p>}

      {editing && (
        <MemberModal member={editing.member} roles={roles} selfId={user._id} managers={managers} members={data.users}
          initialMode={editing.mode} canCreate={seatsLeft > 0}
          defaultReportsTo={editing.reportsTo || (user.role === 'operational_manager' ? user._id : '')} lockManager={user.role === 'operational_manager'} onClose={() => setEditing(null)}
          onSaved={() => { load(); bumpData(); }}
          onDelete={editing.member && !isLastAdmin(editing.member) ? (member) => { setEditing(null); setDeleting(member); } : undefined} />
      )}
      {deleting && <DeleteMemberModal member={deleting} members={data.users} onClose={() => setDeleting(null)} onDeleted={() => { load(); bumpData(); }} />}
    </div>
  );
}
