import React from 'react';
import Layout from '../../components/common/Layout';
import AuditLog from '../../components/audit/AuditLog';

export default function AuditLogPage() {
  return (
    <Layout>
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Audit Log</h1>
        <p className="text-gray-600 dark:text-slate-400">System activity and compliance audit trail</p>
      </div>
      <AuditLog />
    </Layout>
  );
}
