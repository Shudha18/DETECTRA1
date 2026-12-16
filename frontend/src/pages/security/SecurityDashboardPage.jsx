import React from 'react';
import Layout from '../../components/common/Layout';
import Card from '../../components/common/Card';
import SecurityStats from '../../components/audit/SecurityStats';
import IntegrityCheck from '../../components/audit/IntegrityCheck';
import SecurityAlerts from '../../components/audit/SecurityAlerts';
import SecurityConfig from '../../components/audit/SecurityConfig';
import AuditLog from '../../components/audit/AuditLog';
import useAuth from '../../hooks/useAuth';

export default function SecurityDashboardPage() {
  const { isAdmin } = useAuth();

  return (
    <Layout>
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Security Dashboard</h1>
        <p className="text-gray-600 dark:text-slate-400">Security monitoring, audit integrity and alerts</p>
      </div>

      <div className="space-y-6">
        <SecurityStats />

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <IntegrityCheck />
          <Card title="About this dashboard" subtitle="Module 8 — audit &amp; security hardening">
            <ul className="text-sm text-gray-700 dark:text-slate-300 space-y-2 list-disc pl-5">
              <li>Every audit event is chained with a SHA-256 hash (previous + current) for tamper evidence.</li>
              <li>Failed logins, token failures and authorization denials are monitored automatically.</li>
              <li>Repeated attacks raise security alerts that can be acknowledged and resolved here.</li>
              <li>Request IDs correlate an action across the whole event trail.</li>
            </ul>
          </Card>
        </div>

        <SecurityAlerts />

        {isAdmin() && <SecurityConfig />}

        <Card title="Security Activity" subtitle="Recent security-related audit events from the backend">
          <AuditLog showFilters limit={10} />
        </Card>

        <Card title="Break-glass Access" subtitle="Emergency override — information only">
          <p className="text-sm text-gray-700 dark:text-slate-300">
            Break-glass access is an audited foundation that grants no access by itself.
            When invoked by an authorized user through the API, the request is logged to the
            tamper-evident audit chain and can be reviewed here as a security alert.
            No front-end invocation exists — all break-glass actions must go through the backend API.
          </p>
        </Card>
      </div>
    </Layout>
  );
}
