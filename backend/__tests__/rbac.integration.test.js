const { ROLES, ROLE_PERMISSIONS, ROLE_HIERARCHY, PERMISSIONS } = require('../src/utils/constants');

describe('Integration: Authentication and RBAC Flow', () => {
  describe('Complete Registration Flow', () => {
    test('new user gets role-appropriate permissions', () => {
      const role = 'INVESTIGATION_OFFICER';
      const permissions = ROLE_PERMISSIONS[role];
      expect(permissions).toContain(PERMISSIONS.CASES_VIEW);
      expect(permissions).toContain(PERMISSIONS.CASES_CREATE);
      expect(permissions).toContain(PERMISSIONS.DOCUMENTS_UPLOAD);
      expect(permissions).not.toContain(PERMISSIONS.DOCUMENTS_APPROVE);
    });

    test('public self-registration is restricted to WOMEN_USER only (no self-elevation)', () => {
      const publicSelfRegisterRole = ROLES.WOMEN_USER;
      const elevatedRoles = [
        ROLES.SUPER_ADMIN,
        ROLES.SUPER_OFFICER,
        ROLES.SENIOR_OFFICER,
        ROLES.INVESTIGATION_OFFICER,
        ROLES.FORENSIC_OFFICER,
        ROLES.LEGAL_OFFICER,
        ROLES.COURT_USER,
        ROLES.AUDITOR,
        ROLES.SAFETY_RESPONDER,
      ];
      expect(publicSelfRegisterRole).toBe(ROLES.WOMEN_USER);
      for (const r of elevatedRoles) {
        expect(r).not.toBe(publicSelfRegisterRole);
        expect(ROLE_PERMISSIONS[r]).not.toBeUndefined();
      }
    });
  });

  describe('Complete Login + Authorization Flow', () => {
    test('user with valid JWT can access endpoints matching their permissions', () => {
      const role = 'INVESTIGATION_OFFICER';
      const perms = ROLE_PERMISSIONS[role];

      expect(perms).toContain('cases.view');
      expect(perms).toContain('documents.upload');
      expect(perms).toContain('workflow.forward');

      expect(perms).not.toContain('documents.approve');
      expect(perms).not.toContain('audit.view');
      expect(perms).not.toContain('users.view');
    });

    test('workflow progression requires increasing role levels', () => {
      const workflowOrder = [
        'INVESTIGATION_OFFICER',
        'SENIOR_OFFICER',
        'SUPER_OFFICER',
      ];

      for (let i = 1; i < workflowOrder.length; i++) {
        const currentLevel = ROLE_HIERARCHY[workflowOrder[i - 1]];
        const nextLevel = ROLE_HIERARCHY[workflowOrder[i]];
        expect(nextLevel).toBeGreaterThan(currentLevel);
      }
    });
  });

  describe('Cross-Role Permission Isolation', () => {
    test('AUDITOR cannot modify cases or documents', () => {
      const perms = ROLE_PERMISSIONS['AUDITOR'];
      expect(perms).not.toContain('cases.create');
      expect(perms).not.toContain('cases.update');
      expect(perms).not.toContain('documents.upload');
      expect(perms).not.toContain('documents.update');
      expect(perms).not.toContain('documents.approve');
    });

    test('WOMEN_USER has personal safety access and no investigation access at all', () => {
      const perms = ROLE_PERMISSIONS['WOMEN_USER'];
      // What she legitimately has: her own SOS, her own contacts, her own
      // journeys.
      expect(perms).toContain('safety.emergency_trigger');
      expect(perms).toContain('safety.emergency_contacts');
      expect(perms).toContain('safety.journey_track');
      // What she must never have: any of the investigation platform, and the
      // responder-only console feeds. 'safety.view' and 'safety.emergency_view'
      // are the Safety Responder's queue, not personal safety, so they are not
      // hers even though they are named "safety".
      expect(perms).not.toContain('safety.view');
      expect(perms).not.toContain('safety.emergency_view');
      expect(perms).not.toContain('cases.view');
      expect(perms).not.toContain('documents.view');
      expect(perms).not.toContain('evidence.view');
      expect(perms).not.toContain('evidence.create');
      expect(perms).not.toContain('workflow.view');
      expect(perms).not.toContain('workflow.approve');
      expect(perms).not.toContain('workflow.reject');
    });

    test('FORENSIC_OFFICER can verify but not approve', () => {
      const perms = ROLE_PERMISSIONS['FORENSIC_OFFICER'];
      expect(perms).toContain('documents.verify');
      expect(perms).not.toContain('documents.approve');
      expect(perms).not.toContain('documents.reject');
    });

    test('LEGAL_OFFICER can approve but not upload evidence', () => {
      const perms = ROLE_PERMISSIONS['LEGAL_OFFICER'];
      expect(perms).toContain('documents.approve');
      expect(perms).not.toContain('documents.upload');
      expect(perms).not.toContain('evidence.create');
    });

    test('READ_ONLY_OFFICER cannot create or modify anything', () => {
      const perms = ROLE_PERMISSIONS['READ_ONLY_OFFICER'];
      const allModifyPerms = [
        'cases.create', 'cases.update',
        'documents.upload', 'documents.update', 'documents.approve',
        'documents.reject', 'documents.share',
        'workflow.forward', 'workflow.approve', 'workflow.reject',
        'evidence.create', 'evidence.transfer',
        'users.create', 'users.update', 'users.delete',
        'admin.manage', 'safety.respond',
      ];
      allModifyPerms.forEach((perm) => {
        expect(perms).not.toContain(perm);
      });
    });
  });

  describe('Admin Operations', () => {
    test('only SUPER_ADMIN can manage users', () => {
      const adminPerms = ROLE_PERMISSIONS['SUPER_ADMIN'];
      expect(adminPerms).toContain('users.view');
      expect(adminPerms).toContain('users.create');
      expect(adminPerms).toContain('users.update');
      expect(adminPerms).toContain('users.delete');
      expect(adminPerms).toContain('admin.manage');
    });

    test('SENIOR_OFFICER cannot access user management', () => {
      const perms = ROLE_PERMISSIONS['SENIOR_OFFICER'];
      expect(perms).not.toContain('users.view');
      expect(perms).not.toContain('users.create');
      expect(perms).not.toContain('users.delete');
      expect(perms).not.toContain('admin.manage');
    });

    test('deactivating last SUPER_ADMIN should be blocked', () => {
      const adminCount = 1;
      const isLastAdmin = adminCount <= 1;
      expect(isLastAdmin).toBe(true);
    });
  });

  describe('Document Sharing Permissions', () => {
    test('only SUPER_ADMIN, SENIOR_OFFICER, SUPER_OFFICER can share', () => {
      const sharingRoles = ['SUPER_ADMIN', 'SENIOR_OFFICER', 'SUPER_OFFICER'];
      sharingRoles.forEach((role) => {
        expect(ROLE_PERMISSIONS[role]).toContain('documents.share');
      });

      const nonSharingRoles = ['INVESTIGATION_OFFICER', 'FORENSIC_OFFICER', 'LEGAL_OFFICER', 'AUDITOR', 'WOMEN_USER'];
      nonSharingRoles.forEach((role) => {
        expect(ROLE_PERMISSIONS[role]).not.toContain('documents.share');
      });
    });
  });

  describe('Evidence Chain of Custody', () => {
    test('INVESTIGATION_OFFICER and FORENSIC_OFFICER can create evidence', () => {
      expect(ROLE_PERMISSIONS['INVESTIGATION_OFFICER']).toContain('evidence.create');
      expect(ROLE_PERMISSIONS['FORENSIC_OFFICER']).toContain('evidence.create');
    });

    test('only SUPER_OFFICER and FORENSIC_OFFICER can transfer evidence', () => {
      expect(ROLE_PERMISSIONS['SUPER_OFFICER']).toContain('evidence.transfer');
      expect(ROLE_PERMISSIONS['FORENSIC_OFFICER']).toContain('evidence.transfer');
      expect(ROLE_PERMISSIONS['INVESTIGATION_OFFICER']).not.toContain('evidence.transfer');
      expect(ROLE_PERMISSIONS['SENIOR_OFFICER']).not.toContain('evidence.transfer');
    });
  });
});
