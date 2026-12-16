import React, { useState, useEffect, useCallback } from 'react';
import Layout from '../../components/common/Layout';
import Modal from '../../components/common/Modal';
import LoadingSpinner from '../../components/common/LoadingSpinner';
import userService from '../../services/user.service';
import useAuth from '../../hooks/useAuth';
import toast from 'react-hot-toast';

const ROLE_LABELS = {
  SUPER_ADMIN: 'Super Admin',
  INVESTIGATION_OFFICER: 'Investigation Officer',
  SENIOR_OFFICER: 'Senior Officer',
  SUPER_OFFICER: 'Super Officer',
  FORENSIC_OFFICER: 'Forensic Officer',
  LEGAL_OFFICER: 'Legal Officer',
  COURT_USER: 'Court User',
  AUDITOR: 'Auditor',
  SAFETY_RESPONDER: 'Safety Responder',
  WOMEN_USER: 'Women User',
  READ_ONLY_OFFICER: 'Read Only Officer',
};

const getRoleBadge = (r) => {
  const colors = {
    SUPER_ADMIN: 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300',
    INVESTIGATION_OFFICER: 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300',
    SENIOR_OFFICER: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-900/40 dark:text-indigo-300',
    SUPER_OFFICER: 'bg-purple-100 text-purple-800 dark:bg-purple-900/40 dark:text-purple-300',
    FORENSIC_OFFICER: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300',
    LEGAL_OFFICER: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300',
    COURT_USER: 'bg-orange-100 text-orange-800 dark:bg-orange-900/40 dark:text-orange-300',
    AUDITOR: 'bg-slate-100 text-slate-800 dark:bg-slate-700 dark:text-slate-300',
    SAFETY_RESPONDER: 'bg-pink-100 text-pink-800 dark:bg-pink-900/40 dark:text-pink-300',
    WOMEN_USER: 'bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-300',
    READ_ONLY_OFFICER: 'bg-teal-100 text-teal-800 dark:bg-teal-900/40 dark:text-teal-300',
  };
  return colors[r] || 'bg-slate-100 text-slate-800 dark:bg-slate-700 dark:text-slate-300';
};

function formatTime(ts) {
  if (!ts) return '-';
  try {
    return new Date(ts).toLocaleString();
  } catch {
    return '-';
  }
}

export default function UserManagementPage() {
  const { hasPermission, user: me } = useAuth();
  const canCreate = hasPermission('users.create');
  const canUpdate = hasPermission('users.update');
  const canManageRoles = hasPermission('users.manage_roles');

  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [filterRole, setFilterRole] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ total: 0, pages: 0, page: 1 });

  const [roles, setRoles] = useState([]);
  const [allPermissions, setAllPermissions] = useState([]);

  const [viewUser, setViewUser] = useState(null);
  const [editUser, setEditUser] = useState(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [permsUser, setPermsUser] = useState(null);
  const [selectedPerms, setSelectedPerms] = useState([]);

  const [confirmAction, setConfirmAction] = useState(null);

  const [createForm, setCreateForm] = useState({
    name: '',
    email: '',
    password: '',
    role: 'INVESTIGATION_OFFICER',
    department: '',
    badgeNumber: '',
  });
  const [editForm, setEditForm] = useState({
    name: '',
    phone: '',
    department: '',
    badgeNumber: '',
  });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    userService.getRoles().then((res) => setRoles(res.data.data.roles)).catch(() => {});
    if (canManageRoles) {
      userService.getPermissionMatrix()
        .then((res) => setAllPermissions(res.data.data.permissions))
        .catch(() => {});
    }
  }, [canManageRoles]);

  const fetchUsers = useCallback(async () => {
    setLoading(true);
    try {
      const params = { page, limit: 15 };
      if (search) params.search = search;
      if (filterRole) params.role = filterRole;
      if (filterStatus) params.isActive = filterStatus === 'true';
      const resp = await userService.getAll(params);
      setUsers(resp.data.data.users);
      setPagination(resp.data.data.pagination);
    } catch (error) {
      toast.error('Failed to load users');
    } finally {
      setLoading(false);
    }
  }, [search, filterRole, filterStatus, page]);

  useEffect(() => {
    fetchUsers();
  }, [fetchUsers]);

  const handleSearch = (e) => {
    e.preventDefault();
    setSearch(searchInput);
    setPage(1);
  };

  const resetFilters = () => {
    setSearchInput('');
    setSearch('');
    setFilterRole('');
    setFilterStatus('');
    setPage(1);
  };

  const openCreate = () => {
    setCreateForm({ name: '', email: '', password: '', role: 'INVESTIGATION_OFFICER', department: '', badgeNumber: '' });
    setCreateOpen(true);
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await userService.create(createForm);
      toast.success('User created');
      setCreateOpen(false);
      fetchUsers();
    } catch (error) {
      toast.error(error?.response?.data?.message || 'Failed to create user');
    } finally {
      setSaving(false);
    }
  };

  const openEdit = (u) => {
    setEditUser(u);
    setEditForm({ name: u.name, phone: u.phone || '', department: u.department || '', badgeNumber: u.badgeNumber || '' });
  };

  const handleEdit = async (e) => {
    e.preventDefault();
    if (!editUser) return;
    setSaving(true);
    try {
      await userService.update(editUser._id, editForm);
      toast.success('User updated');
      setEditUser(null);
      fetchUsers();
    } catch (error) {
      toast.error(error?.response?.data?.message || 'Failed to update user');
    } finally {
      setSaving(false);
    }
  };

  const requestRoleChange = (u, newRole) => {
    if (newRole === u.role) return;
    setConfirmAction({
      title: 'Change role',
      message: `Change ${u.name}'s role from ${ROLE_LABELS[u.role] || u.role} to ${ROLE_LABELS[newRole] || newRole}? Their permissions will be replaced with that role's defaults.`,
      confirmLabel: 'Change role',
      danger: false,
      onConfirm: async () => {
        await userService.changeRole(u._id, newRole);
        toast.success('Role updated');
        fetchUsers();
      },
    });
  };

  const requestStatusChange = (u, activate) => {
    setConfirmAction({
      title: activate ? 'Activate user' : 'Deactivate user',
      message: activate
        ? `Reactivate ${u.name}'s account? They will be able to sign in again.`
        : `Deactivate ${u.name}'s account? They will immediately lose access and be signed out. This is recorded in the audit log.`,
      confirmLabel: activate ? 'Activate' : 'Deactivate',
      danger: !activate,
      onConfirm: async () => {
        await userService.setStatus(u._id, activate);
        toast.success(activate ? 'User activated' : 'User deactivated');
        fetchUsers();
      },
    });
  };

  const openPermissions = (u) => {
    setPermsUser(u);
    setSelectedPerms([...(u.permissions || [])]);
  };

  const savePermissions = async () => {
    if (!permsUser) return;
    setSaving(true);
    try {
      await userService.updatePermissions(permsUser._id, selectedPerms);
      toast.success('Permissions updated');
      setPermsUser(null);
      fetchUsers();
    } catch (error) {
      toast.error(error?.response?.data?.message || 'Failed to update permissions');
    } finally {
      setSaving(false);
    }
  };

  const togglePerm = (perm) => {
    setSelectedPerms((prev) =>
      prev.includes(perm) ? prev.filter((p) => p !== perm) : [...prev, perm]
    );
  };

  const inputClass =
    'w-full px-4 py-2.5 border border-gray-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500 focus:border-transparent';
  const labelClass = 'block text-sm font-medium text-gray-700 dark:text-slate-300 mb-1';

  return (
    <Layout>
      <div className="max-w-7xl mx-auto">
        <div className="mb-8 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-gray-900 dark:text-white">User Management</h1>
            <p className="text-gray-500 dark:text-slate-400 mt-1">Manage users, roles, and permissions</p>
          </div>
          {canCreate && (
            <button
              onClick={openCreate}
              className="px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-lg transition-colors"
            >
              + Add User
            </button>
          )}
        </div>

        {/* Filters */}
        <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-gray-200 dark:border-slate-700 p-6 mb-6">
          <form onSubmit={handleSearch} className="flex flex-col lg:flex-row gap-4">
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search by name, email, badge, department..."
              className={`${inputClass} flex-1`}
            />
            <select
              value={filterRole}
              onChange={(e) => { setFilterRole(e.target.value); setPage(1); }}
              className={`${inputClass} lg:w-56`}
            >
              <option value="">All Roles</option>
              {roles.map((r) => (
                <option key={r.value} value={r.value}>{r.label}</option>
              ))}
            </select>
            <select
              value={filterStatus}
              onChange={(e) => { setFilterStatus(e.target.value); setPage(1); }}
              className={`${inputClass} lg:w-44`}
            >
              <option value="">All Status</option>
              <option value="true">Active</option>
              <option value="false">Inactive</option>
            </select>
            <button
              type="submit"
              className="px-6 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-medium rounded-lg transition-colors"
            >
              Search
            </button>
            <button
              type="button"
              onClick={resetFilters}
              className="px-4 py-2.5 border border-gray-300 dark:border-slate-600 text-gray-700 dark:text-slate-300 font-medium rounded-lg hover:bg-gray-50 dark:hover:bg-slate-700 transition-colors"
            >
              Reset
            </button>
          </form>
        </div>

        {/* Table */}
        <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-gray-200 dark:border-slate-700 overflow-hidden">
          {loading ? (
            <LoadingSpinner message="Loading users..." />
          ) : users.length === 0 ? (
            <div className="p-12 text-center text-gray-500 dark:text-slate-400">No users found</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead className="bg-gray-50 dark:bg-slate-900">
                  <tr>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-slate-400 uppercase tracking-wider">Name</th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-slate-400 uppercase tracking-wider">Email</th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-slate-400 uppercase tracking-wider">Role</th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-slate-400 uppercase tracking-wider">Department</th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-slate-400 uppercase tracking-wider">Status</th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-slate-400 uppercase tracking-wider">Last Login</th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-slate-400 uppercase tracking-wider">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200 dark:divide-slate-700">
                  {users.map((u) => (
                    <tr key={u._id} className="hover:bg-gray-50 dark:hover:bg-slate-700/50">
                      <td className="px-6 py-4 whitespace-nowrap">
                        <div className="flex items-center gap-3">
                          <div className="w-8 h-8 rounded-full bg-blue-600 flex items-center justify-center text-white text-xs font-bold flex-shrink-0">
                            {u.name?.charAt(0)?.toUpperCase() || 'U'}
                          </div>
                          <div>
                            <div className="text-sm font-medium text-gray-900 dark:text-white">{u.name}</div>
                            {u.badgeNumber && (
                              <div className="text-xs text-gray-400 dark:text-slate-500">#{u.badgeNumber}</div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500 dark:text-slate-400">{u.email}</td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${getRoleBadge(u.role)}`}>
                          {ROLE_LABELS[u.role] || u.role}
                        </span>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500 dark:text-slate-400">{u.department || '-'}</td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${u.isActive ? 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300' : 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300'}`}>
                          {u.isActive ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500 dark:text-slate-400">{formatTime(u.lastLogin)}</td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <div className="flex items-center gap-2 flex-wrap text-xs">
                          <button
                            onClick={() => setViewUser(u)}
                            className="px-2.5 py-1 bg-slate-100 dark:bg-slate-700 text-gray-700 dark:text-slate-200 rounded-md hover:bg-slate-200 dark:hover:bg-slate-600"
                          >
                            View
                          </button>

                          {canManageRoles && u._id !== me?._id && (
                            <select
                              value={u.role}
                              onChange={(e) => requestRoleChange(u, e.target.value)}
                              className="px-2.5 py-1 text-xs border border-gray-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-700 text-gray-900 dark:text-white"
                              title="Change role"
                            >
                              {roles.map((r) => (
                                <option key={r.value} value={r.value}>{r.label}</option>
                              ))}
                            </select>
                          )}

                          {canUpdate && u._id !== me?._id && u.isActive && (
                            <button
                              onClick={() => requestStatusChange(u, false)}
                              className="px-2.5 py-1 bg-red-50 dark:bg-red-900/30 text-red-700 dark:text-red-300 rounded-md hover:bg-red-100 dark:hover:bg-red-900/50"
                            >
                              Deactivate
                            </button>
                          )}
                          {canUpdate && u._id !== me?._id && !u.isActive && (
                            <button
                              onClick={() => requestStatusChange(u, true)}
                              className="px-2.5 py-1 bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300 rounded-md hover:bg-emerald-100 dark:hover:bg-emerald-900/50"
                            >
                              Activate
                            </button>
                          )}
                          {canUpdate && (
                            <button
                              onClick={() => openEdit(u)}
                              className="px-2.5 py-1 bg-slate-100 dark:bg-slate-700 text-gray-700 dark:text-slate-200 rounded-md hover:bg-slate-200 dark:hover:bg-slate-600"
                            >
                              Edit
                            </button>
                          )}
                          {canManageRoles && (
                            <button
                              onClick={() => openPermissions(u)}
                              className="px-2.5 py-1 bg-indigo-50 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-300 rounded-md hover:bg-indigo-100 dark:hover:bg-indigo-900/50"
                            >
                              Permissions
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {pagination.pages > 1 && (
            <div className="px-6 py-4 border-t border-gray-200 dark:border-slate-700 flex items-center justify-between">
              <p className="text-sm text-gray-500 dark:text-slate-400">
                Page {pagination.page} of {pagination.pages} ({pagination.total} users)
              </p>
              <div className="flex gap-2">
                <button
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={page === 1}
                  className="px-3 py-1 text-sm border border-gray-300 dark:border-slate-600 rounded disabled:opacity-50 dark:text-white"
                >
                  Previous
                </button>
                <button
                  onClick={() => setPage((p) => Math.min(pagination.pages, p + 1))}
                  disabled={page >= pagination.pages}
                  className="px-3 py-1 text-sm border border-gray-300 dark:border-slate-600 rounded disabled:opacity-50 dark:text-white"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* View user modal */}
      <Modal
        isOpen={!!viewUser}
        onClose={() => setViewUser(null)}
        title={viewUser?.name || 'User details'}
        size="md"
        actions={
          <button onClick={() => setViewUser(null)} className="px-4 py-2 bg-slate-100 dark:bg-slate-700 text-gray-700 dark:text-slate-200 rounded-lg text-sm font-medium">
            Close
          </button>
        }
      >
        {viewUser && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-4 text-sm">
              <div>
                <p className="text-xs text-gray-400 uppercase">Email</p>
                <p className="font-medium text-gray-900 dark:text-white mt-1 break-all">{viewUser.email}</p>
              </div>
              <div>
                <p className="text-xs text-gray-400 uppercase">Role</p>
                <p className="mt-1">
                  <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${getRoleBadge(viewUser.role)}`}>
                    {ROLE_LABELS[viewUser.role] || viewUser.role}
                  </span>
                </p>
              </div>
              <div>
                <p className="text-xs text-gray-400 uppercase">Department</p>
                <p className="font-medium text-gray-900 dark:text-white mt-1">{viewUser.department || '-'}</p>
              </div>
              <div>
                <p className="text-xs text-gray-400 uppercase">Badge Number</p>
                <p className="font-medium text-gray-900 dark:text-white mt-1">{viewUser.badgeNumber || '-'}</p>
              </div>
              <div>
                <p className="text-xs text-gray-400 uppercase">Phone</p>
                <p className="font-medium text-gray-900 dark:text-white mt-1">{viewUser.phone || '-'}</p>
              </div>
              <div>
                <p className="text-xs text-gray-400 uppercase">Status</p>
                <p className="font-medium text-gray-900 dark:text-white mt-1">{viewUser.isActive ? 'Active' : 'Inactive'}</p>
              </div>
              <div>
                <p className="text-xs text-gray-400 uppercase">Last Login</p>
                <p className="font-medium text-gray-900 dark:text-white mt-1">{formatTime(viewUser.lastLogin)}</p>
              </div>
              <div>
                <p className="text-xs text-gray-400 uppercase">MFA</p>
                <p className="font-medium text-gray-900 dark:text-white mt-1">{viewUser.mfaEnabled ? 'Enabled' : 'Not enabled'}</p>
              </div>
              <div>
                <p className="text-xs text-gray-400 uppercase">Created</p>
                <p className="font-medium text-gray-900 dark:text-white mt-1">{formatTime(viewUser.createdAt)}</p>
              </div>
            </div>

            <div>
              <p className="text-xs text-gray-400 uppercase mb-2">Permissions ({viewUser.permissions?.length || 0})</p>
              <div className="flex flex-wrap gap-1.5">
                {(viewUser.permissions || []).map((p) => (
                  <span key={p} className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-300">
                    {p}
                  </span>
                ))}
                {(viewUser.permissions || []).length === 0 && (
                  <span className="text-sm text-gray-400">No permissions</span>
                )}
              </div>
            </div>

            {viewUser._id && (
              <div>
                <p className="text-xs text-gray-400 uppercase mb-2">Recent activity</p>
                <div className="text-sm text-gray-600 dark:text-slate-300">
                  Last signed in {formatTime(viewUser.lastLogin)}
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Create user modal */}
      <Modal
        isOpen={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Add User"
        size="md"
        actions={
          <>
            <button
              onClick={() => setCreateOpen(false)}
              className="px-4 py-2 bg-slate-100 dark:bg-slate-700 text-gray-700 dark:text-slate-200 rounded-lg text-sm font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="create-user-form"
              disabled={saving}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm font-medium disabled:opacity-50"
            >
              {saving ? 'Creating...' : 'Create User'}
            </button>
          </>
        }
      >
        <form id="create-user-form" onSubmit={handleCreate} className="space-y-4">
          <div>
            <label className={labelClass}>Full Name *</label>
            <input
              type="text"
              required
              value={createForm.name}
              onChange={(e) => setCreateForm({ ...createForm, name: e.target.value })}
              className={inputClass}
              placeholder="Jane Doe"
            />
          </div>
          <div>
            <label className={labelClass}>Email *</label>
            <input
              type="email"
              required
              value={createForm.email}
              onChange={(e) => setCreateForm({ ...createForm, email: e.target.value })}
              className={inputClass}
              placeholder="jane@agency.gov"
            />
          </div>
          <div>
            <label className={labelClass}>Role</label>
            <select
              value={createForm.role}
              onChange={(e) => setCreateForm({ ...createForm, role: e.target.value })}
              className={inputClass}
            >
              {roles.map((r) => (
                <option key={r.value} value={r.value}>{r.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelClass}>Temporary Password (optional — auto-generated if blank)</label>
            <input
              type="password"
              value={createForm.password}
              onChange={(e) => setCreateForm({ ...createForm, password: e.target.value })}
              className={inputClass}
              placeholder="Min 8 chars with a number"
            />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className={labelClass}>Department</label>
              <input
                type="text"
                value={createForm.department}
                onChange={(e) => setCreateForm({ ...createForm, department: e.target.value })}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Badge Number</label>
              <input
                type="text"
                value={createForm.badgeNumber}
                onChange={(e) => setCreateForm({ ...createForm, badgeNumber: e.target.value })}
                className={inputClass}
              />
            </div>
          </div>
        </form>
      </Modal>

      {/* Edit user modal */}
      <Modal
        isOpen={!!editUser}
        onClose={() => setEditUser(null)}
        title={editUser ? `Edit ${editUser.name}` : 'Edit user'}
        size="md"
        actions={
          <>
            <button onClick={() => setEditUser(null)} className="px-4 py-2 bg-slate-100 dark:bg-slate-700 text-gray-700 dark:text-slate-200 rounded-lg text-sm font-medium">
              Cancel
            </button>
            <button
              type="submit"
              form="edit-user-form"
              disabled={saving}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm font-medium disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Save Changes'}
            </button>
          </>
        }
      >
        <form id="edit-user-form" onSubmit={handleEdit} className="space-y-4">
          <div>
            <label className={labelClass}>Full Name *</label>
            <input
              type="text"
              required
              value={editForm.name}
              onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
              className={inputClass}
            />
          </div>
          <div>
            <label className={labelClass}>Phone</label>
            <input
              type="text"
              value={editForm.phone}
              onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
              className={inputClass}
            />
          </div>
          <div>
            <label className={labelClass}>Department</label>
            <input
              type="text"
              value={editForm.department}
              onChange={(e) => setEditForm({ ...editForm, department: e.target.value })}
              className={inputClass}
            />
          </div>
          <div>
            <label className={labelClass}>Badge Number</label>
            <input
              type="text"
              value={editForm.badgeNumber}
              onChange={(e) => setEditForm({ ...editForm, badgeNumber: e.target.value })}
              className={inputClass}
            />
          </div>
        </form>
      </Modal>

      {/* Permissions modal */}
      <Modal
        isOpen={!!permsUser}
        onClose={() => setPermsUser(null)}
        title={permsUser ? `Permissions — ${permsUser.name}` : 'Manage permissions'}
        size="lg"
        actions={
          <>
            <button onClick={() => setPermsUser(null)} className="px-4 py-2 bg-slate-100 dark:bg-slate-700 text-gray-700 dark:text-slate-200 rounded-lg text-sm font-medium">
              Cancel
            </button>
            <button
              onClick={savePermissions}
              disabled={saving}
              className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-sm font-medium disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Save Permissions'}
            </button>
          </>
        }
      >
        {permsUser && (
          <div>
            <p className="text-sm text-gray-500 dark:text-slate-400 mb-4">
              Grant or revoke granular permissions for this user. Note: granting permissions here is a custom override on top of the role defaults.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-[50vh] overflow-y-auto">
              {allPermissions.map((perm) => {
                const group = perm.split('.')[0];
                return (
                  <label
                    key={perm}
                    className="flex items-center gap-3 p-2.5 rounded-lg border border-gray-200 dark:border-slate-700 hover:bg-gray-50 dark:hover:bg-slate-700/50 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={selectedPerms.includes(perm)}
                      onChange={() => togglePerm(perm)}
                      className="w-4 h-4 text-indigo-600 rounded"
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-gray-900 dark:text-white">{perm}</p>
                      <p className="text-[11px] text-gray-400 uppercase">{group}</p>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>
        )}
      </Modal>

      {/* Confirmation modal */}
      <Modal
        isOpen={!!confirmAction}
        onClose={() => setConfirmAction(null)}
        title={confirmAction?.title || 'Confirm action'}
        size="sm"
        actions={
          <>
            <button
              onClick={() => setConfirmAction(null)}
              className="px-4 py-2 bg-slate-100 dark:bg-slate-700 text-gray-700 dark:text-slate-200 rounded-lg text-sm font-medium"
            >
              Cancel
            </button>
            <button
              onClick={async () => {
                try {
                  await confirmAction.onConfirm();
                  toast.success(`Completed: ${confirmAction.title}`);
                } catch (error) {
                  toast.error(error?.response?.data?.message || 'Action failed');
                } finally {
                  setConfirmAction(null);
                }
              }}
              className={`px-4 py-2 rounded-lg text-sm font-medium text-white ${
                confirmAction?.danger ? 'bg-red-600 hover:bg-red-700' : 'bg-blue-600 hover:bg-blue-700'
              }`}
            >
              {confirmAction?.confirmLabel || 'Confirm'}
            </button>
          </>
        }
      >
        <p className="text-sm text-gray-600 dark:text-slate-300">{confirmAction?.message}</p>
      </Modal>
    </Layout>
  );
}