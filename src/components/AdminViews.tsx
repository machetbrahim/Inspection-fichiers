import React, { useEffect, useState } from 'react';
import { Check, Plus, Trash2 } from 'lucide-react';
import {
  CORE_TEAM_ROSTER,
  DRIVE_FOLDERS,
  Revision,
  ROLE_PERMISSIONS,
  RuntimeHealth,
  StudioNotification,
  TeamMember,
  UserRole,
} from '../types';
import {
  addTeamMember,
  deleteTeamMember,
  markNotificationRead,
  updateTeamMember,
} from '../lib/studioStore';

export const CorrectionHistoryView: React.FC<{
  revisions: Revision[];
  activeBookTitle: string | null;
}> = ({ revisions, activeBookTitle }) => (
  <div className="space-y-6">
    <div>
      <p className="text-xs text-[#5C6675] mb-1">
        Immutable Audit Log · {activeBookTitle || 'Select a book to inspect history'}
      </p>
      <h1 className="text-3xl font-editorial font-semibold text-[#0F2B4C] tracking-tight">
        Correction History
      </h1>
    </div>

    <div className="bg-white border border-[#E3E0D7] rounded-lg overflow-hidden">
      {revisions.length === 0 ? (
        <p className="p-10 text-center text-sm text-[#5C6675]">
          No revision entries recorded yet for the active project.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[#E3E0D7] bg-[#FAF9F6] text-left text-xs text-[#5C6675]">
                <th className="py-3 px-5 font-medium">Action</th>
                <th className="py-3 px-3 font-medium">Actor</th>
                <th className="py-3 px-3 font-medium">Workflow Stage</th>
                <th className="py-3 px-5 font-medium">Summary</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFECE5]">
              {revisions.map((r) => (
                <tr key={r.id}>
                  <td className="py-3 px-5 font-semibold text-[#0F2B4C]">{r.action}</td>
                  <td className="py-3 px-3 text-xs text-[#334155]">
                    {r.actorName} · {r.actorRole}
                  </td>
                  <td className="py-3 px-3 text-xs text-[#1D5FA7] font-medium">{r.workflowState}</td>
                  <td className="py-3 px-5 text-xs text-[#5C6675]">{r.summary}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  </div>
);

export const TeamManagementView: React.FC<{
  userId: string;
  team: TeamMember[];
  onRefresh: () => Promise<void>;
}> = ({ userId, team, onRefresh }) => {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<UserRole>('member');
  const [department, setDepartment] = useState('Editorial QA');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const missingCore = CORE_TEAM_ROSTER.filter(
    (c) => !team.some((t) => t.displayName.toLowerCase() === c.displayName.toLowerCase())
  );

  const seedCoreTeam = async () => {
    setBusy(true);
    setNotice(null);
    try {
      for (const d of missingCore) {
        await addTeamMember(userId, { ...d, status: 'Active' });
      }
      await onRefresh();
      setNotice('Core authorized team saved to Firestore.');
    } finally {
      setBusy(false);
    }
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !email.trim()) return;
    setBusy(true);
    setNotice(null);
    try {
      await addTeamMember(userId, {
        displayName: name.trim(),
        email: email.trim(),
        role,
        department: department.trim() || 'Editorial',
        status: 'Active',
      });
      setNotice(`Added ${name.trim()} to the authorized studio roster.`);
      setName('');
      setEmail('');
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const displayRows: (TeamMember & { isUnsavedCore?: boolean })[] = [
    ...team,
    ...missingCore.map((c, idx) => ({
      id: `core_${idx}`,
      ownerId: userId,
      displayName: c.displayName,
      email: c.email,
      role: c.role,
      department: c.department,
      status: 'Active' as const,
      isUnsavedCore: true,
    })),
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs text-[#5C6675] mb-1">
            Role-Based Access Control · {displayRows.length} Authorized Team Members
          </p>
          <h1 className="text-3xl font-editorial font-semibold text-[#0F2B4C] tracking-tight">
            Team Management
          </h1>
        </div>
        {missingCore.length > 0 && (
          <button
            onClick={seedCoreTeam}
            disabled={busy}
            className="px-4 py-2 text-xs font-semibold bg-[#1D5FA7] text-white rounded-md hover:bg-[#174d89] disabled:opacity-50"
          >
            {busy ? 'Saving...' : 'Save Core Team to Database'}
          </button>
        )}
      </div>

      {notice && (
        <div className="px-4 py-2.5 text-xs bg-[#ECFDF5] border border-[#A7F3D0] text-[#065F46] rounded-md">
          {notice}
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className="xl:col-span-8 space-y-6">
          <div className="bg-white border border-[#E3E0D7] rounded-lg overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[#E3E0D7] bg-[#FAF9F6] text-left text-xs text-[#5C6675]">
                    <th className="py-3 px-5 font-medium">Member</th>
                    <th className="py-3 px-3 font-medium">Role</th>
                    <th className="py-3 px-3 font-medium">Department</th>
                    <th className="py-3 px-3 font-medium">Status</th>
                    <th className="py-3 px-5 font-medium text-right">Remove</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFECE5]">
                  {displayRows.map((m) => (
                    <tr key={m.id}>
                      <td className="py-3 px-5">
                        <p className="font-semibold text-[#0F2B4C]">{m.displayName}</p>
                        <p className="text-xs text-[#5C6675]">{m.email}</p>
                      </td>
                      <td className="py-3 px-3">
                        {m.isUnsavedCore ? (
                          <span className="text-xs font-medium text-[#0F2B4C]">
                            {ROLE_PERMISSIONS.find((r) => r.role === m.role)?.label || m.role}
                          </span>
                        ) : (
                          <select
                            value={m.role}
                            onChange={async (e) => {
                              await updateTeamMember(m.id, { role: e.target.value as UserRole });
                              await onRefresh();
                            }}
                            className="px-2 py-1 text-xs border border-[#D4D0C5] rounded bg-white"
                          >
                            {ROLE_PERMISSIONS.map((r) => (
                              <option key={r.role} value={r.role}>{r.label}</option>
                            ))}
                          </select>
                        )}
                      </td>
                      <td className="py-3 px-3 text-xs text-[#5C6675]">{m.department}</td>
                      <td className="py-3 px-3">
                        {m.isUnsavedCore ? (
                          <span className="text-xs font-medium text-[#1D5FA7]">Core Roster</span>
                        ) : (
                          <select
                            value={m.status}
                            onChange={async (e) => {
                              await updateTeamMember(m.id, {
                                status: e.target.value as TeamMember['status'],
                              });
                              await onRefresh();
                            }}
                            className="px-2 py-1 text-xs border border-[#D4D0C5] rounded bg-white text-[#1D5FA7] font-medium"
                          >
                            <option value="Active">Active</option>
                            <option value="Invited">Invited</option>
                            <option value="Suspended">Suspended</option>
                          </select>
                        )}
                      </td>
                      <td className="py-3 px-5 text-right">
                        {!m.isUnsavedCore ? (
                          <button
                            onClick={async () => {
                              await deleteTeamMember(m.id);
                              await onRefresh();
                            }}
                            className="p-1.5 text-[#991B1B] hover:bg-[#FEE2E2] rounded"
                            title="Remove member"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        ) : (
                          <span className="text-[11px] text-[#7A828F]">Core</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-white border border-[#E3E0D7] rounded-lg p-5">
            <h2 className="text-base font-semibold text-[#0F2B4C] mb-3">Role Permissions Matrix</h2>
            <div className="divide-y divide-[#EFECE5] text-xs">
              {ROLE_PERMISSIONS.map((item) => (
                <div key={item.role} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                  <span className="font-semibold text-[#0F2B4C] sm:w-44 shrink-0">{item.label}</span>
                  <span className="text-[#5C6675] flex-1">{item.permissions}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        <form onSubmit={handleAdd} className="xl:col-span-4 bg-white border border-[#E3E0D7] rounded-lg p-5 space-y-3">
          <h2 className="text-base font-semibold text-[#0F2B4C]">Add Authorized Member</h2>
          <p className="text-xs text-[#5C6675]">
            Add every team member allowed to work in BM Academy. Their name will appear immediately in all book reviewer assignment menus.
          </p>
          <div>
            <label className="block text-xs text-[#5C6675] mb-1">Full Name</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Yacine Benali"
              className="w-full px-3 py-1.5 text-sm border border-[#D4D0C5] rounded-md"
            />
          </div>
          <div>
            <label className="block text-xs text-[#5C6675] mb-1">Email Address</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="member@domain.com"
              className="w-full px-3 py-1.5 text-sm border border-[#D4D0C5] rounded-md"
            />
          </div>
          <div>
            <label className="block text-xs text-[#5C6675] mb-1">Role</label>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as UserRole)}
              className="w-full px-3 py-1.5 text-sm border border-[#D4D0C5] rounded-md"
            >
              {ROLE_PERMISSIONS.filter((r) => r.role !== 'owner').map((r) => (
                <option key={r.role} value={r.role}>{r.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs text-[#5C6675] mb-1">Department</label>
            <input
              type="text"
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
              className="w-full px-3 py-1.5 text-sm border border-[#D4D0C5] rounded-md"
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="w-full inline-flex items-center justify-center gap-1.5 py-2 text-xs font-semibold bg-[#0F2B4C] text-white rounded-md hover:bg-[#173B66] disabled:opacity-50"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Member</span>
          </button>
        </form>
      </div>
    </div>
  );
};

export const NotificationsView: React.FC<{
  notifications: StudioNotification[];
  onRefresh: () => Promise<void>;
}> = ({ notifications, onRefresh }) => (
  <div className="space-y-6">
    <div>
      <p className="text-xs text-[#5C6675] mb-1">Real-Time Firestore Workspace Notifications</p>
      <h1 className="text-3xl font-editorial font-semibold text-[#0F2B4C] tracking-tight">
        Notifications
      </h1>
    </div>

    <div className="bg-white border border-[#E3E0D7] rounded-lg divide-y divide-[#EFECE5]">
      {notifications.length === 0 ? (
        <p className="p-10 text-center text-sm text-[#5C6675]">No notifications recorded yet.</p>
      ) : (
        notifications.map((n) => (
          <div key={n.id} className={`p-4 flex items-start justify-between gap-4 ${n.read ? 'bg-white' : 'bg-[#FAF9F6]'}`}>
            <div>
              <p className="text-[11px] text-[#5C6675] mb-1">
                {n.type} · {n.actorName} · {n.deliveryStatus}
              </p>
              <h3 className="text-sm font-semibold text-[#0F2B4C]">{n.title}</h3>
              <p className="text-xs text-[#5C6675] mt-0.5">{n.message}</p>
            </div>
            {!n.read && (
              <button
                onClick={async () => {
                  await markNotificationRead(n.id);
                  await onRefresh();
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#0F2B4C] border border-[#D4D0C5] rounded hover:bg-white whitespace-nowrap"
              >
                <Check className="w-3 h-3" />
                <span>Mark read</span>
              </button>
            )}
          </div>
        ))
      )}
    </div>
  </div>
);

export const SettingsView: React.FC = () => {
  const [health, setHealth] = useState<RuntimeHealth | null>(null);

  useEffect(() => {
    fetch('/api/health')
      .then((r) => r.json())
      .then((d) => setHealth(d))
      .catch(() => setHealth(null));
  }, []);

  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <p className="text-xs text-[#5C6675] mb-1">Publishing Configuration & Connected Services</p>
        <h1 className="text-3xl font-editorial font-semibold text-[#0F2B4C] tracking-tight">
          Studio Settings
        </h1>
      </div>

      <div className="bg-white border border-[#E3E0D7] rounded-lg p-6 space-y-4">
        <h2 className="text-base font-semibold text-[#0F2B4C]">Server Capabilities</h2>
        <div className="divide-y divide-[#EFECE5] text-sm">
          <div className="py-3 flex items-center justify-between gap-4">
            <div>
              <p className="font-medium text-[#0F2B4C]">Gemini Vision Inspection Engine</p>
              <p className="text-xs text-[#5C6675]">Server-side model: {health?.visionModel || 'gemini-helium'}</p>
            </div>
            <span className={`text-xs font-semibold ${health?.geminiConfigured ? 'text-[#166534]' : 'text-[#B45309]'}`}>
              {health?.geminiConfigured ? 'Configured on Server' : 'Requires GEMINI_API_KEY in Secrets'}
            </span>
          </div>
          <div className="py-3 flex items-center justify-between gap-4">
            <div>
              <p className="font-medium text-[#0F2B4C]">PDF Processing & Vector Export</p>
              <p className="text-xs text-[#5C6675]">{health?.pdfEngine || 'pdfjs-dist + pdf-lib vector pipeline'}</p>
            </div>
            <span className="text-xs font-semibold text-[#166534]">Ready</span>
          </div>
          <div className="py-3 flex items-center justify-between gap-4">
            <div>
              <p className="font-medium text-[#0F2B4C]">Educational Image Generation</p>
              <p className="text-xs text-[#5C6675]">Nano Banana Pro, Nano Banana 3, Nano Banana Lite (requires billing-enabled key)</p>
            </div>
            <span className="text-xs font-semibold text-[#1D5FA7]">Server Route Ready</span>
          </div>
        </div>
      </div>

      <div className="bg-white border border-[#E3E0D7] rounded-lg p-6 space-y-3">
        <h2 className="text-base font-semibold text-[#0F2B4C]">Google Drive Workflow Folders</h2>
        <p className="text-xs text-[#5C6675] leading-relaxed">
          Google Drive OAuth sync is not yet connected. Until Drive is connected, export deliverables manually (Final PDF and editable BUILD `.bmbuild.zip`) and place them in the designated folder structure below.
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
          {DRIVE_FOLDERS.map((folder, i) => (
            <div key={folder} className="border border-[#E3E0D7] rounded-md p-3 bg-[#FAF9F6] flex items-center justify-between">
              <span className="text-sm font-semibold text-[#0F2B4C]" dir="rtl">{folder}</span>
              <span className="text-[11px] text-[#5C6675]">Stage {i + 1}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="bg-white border border-[#E3E0D7] rounded-lg p-6 space-y-2">
        <h2 className="text-base font-semibold text-[#0F2B4C]">Publishing Governance & Security</h2>
        <p className="text-xs text-[#5C6675] leading-relaxed">
          All API credentials remain strictly on the server. Firestore enforces verified identity, role-gated updates, immutable revision audit logs, and isolated user email records. Review and tailor your project security rules before sharing broadly with external teams.
        </p>
      </div>
    </div>
  );
};
