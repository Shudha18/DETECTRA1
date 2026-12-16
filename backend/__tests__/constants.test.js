const jwt = require('jsonwebtoken');
const { ROLES, ROLE_PERMISSIONS, PERMISSIONS, ROLE_HIERARCHY } = require('../src/utils/constants');

describe('Permission Matrix', () => {
  test('every role has a permissions array', () => {
    Object.values(ROLES).forEach((role) => {
      expect(Array.isArray(ROLE_PERMISSIONS[role])).toBe(true);
      expect(ROLE_PERMISSIONS[role].length).toBeGreaterThan(0);
    });
  });

  test('SUPER_ADMIN has all permissions', () => {
    const allPerms = Object.values(PERMISSIONS);
    const adminPerms = ROLE_PERMISSIONS[ROLES.SUPER_ADMIN];
    allPerms.forEach((perm) => {
      expect(adminPerms).toContain(perm);
    });
  });

  test('INVESTIGATION_OFFICER cannot approve documents', () => {
    const perms = ROLE_PERMISSIONS[ROLES.INVESTIGATION_OFFICER];
    expect(perms).not.toContain(PERMISSIONS.DOCUMENTS_APPROVE);
    expect(perms).not.toContain(PERMISSIONS.DOCUMENTS_REJECT);
    expect(perms).not.toContain(PERMISSIONS.USERS_MANAGE);
  });

  test('INVESTIGATION_OFFICER can upload and forward', () => {
    const perms = ROLE_PERMISSIONS[ROLES.INVESTIGATION_OFFICER];
    expect(perms).toContain(PERMISSIONS.DOCUMENTS_UPLOAD);
    expect(perms).toContain(PERMISSIONS.WORKFLOW_FORWARD);
    expect(perms).toContain(PERMISSIONS.CASES_CREATE);
  });

  test('SENIOR_OFFICER can approve/reject but not admin manage', () => {
    const perms = ROLE_PERMISSIONS[ROLES.SENIOR_OFFICER];
    expect(perms).toContain(PERMISSIONS.DOCUMENTS_APPROVE);
    expect(perms).toContain(PERMISSIONS.DOCUMENTS_REJECT);
    expect(perms).toContain(PERMISSIONS.WORKFLOW_SEND_BACK);
    expect(perms).not.toContain(PERMISSIONS.ADMIN_MANAGE);
  });

  test('AUDITOR can only view, cannot modify anything', () => {
    const perms = ROLE_PERMISSIONS[ROLES.AUDITOR];
    expect(perms).toContain(PERMISSIONS.AUDIT_VIEW);
    expect(perms).toContain(PERMISSIONS.CASES_VIEW);
    expect(perms).not.toContain(PERMISSIONS.CASES_CREATE);
    expect(perms).not.toContain(PERMISSIONS.CASES_UPDATE);
    expect(perms).not.toContain(PERMISSIONS.DOCUMENTS_UPLOAD);
    expect(perms).not.toContain(PERMISSIONS.DOCUMENTS_APPROVE);
    expect(perms).not.toContain(PERMISSIONS.USERS_VIEW);
  });

  test('WOMEN_USER is personal safety only, with no investigation access', () => {
    // A WOMEN_USER is a woman using DETECTRA to stay safe, not an employee of
    // the investigation platform. She must hold no case, document, evidence,
    // audit or admin permission at all. Her whole set is three permissions,
    // each of which acts only on her own records.
    const perms = ROLE_PERMISSIONS[ROLES.WOMEN_USER];
    expect(perms).toEqual(
      expect.arrayContaining([
        PERMISSIONS.EMERGENCY_TRIGGER,
        PERMISSIONS.EMERGENCY_CONTACTS_MANAGE,
        PERMISSIONS.JOURNEY_TRACK,
      ])
    );
    for (const internal of [
      PERMISSIONS.CASES_VIEW,
      PERMISSIONS.DOCUMENTS_VIEW,
      PERMISSIONS.DOCUMENTS_UPLOAD,
      PERMISSIONS.EVIDENCE_VIEW,
      PERMISSIONS.EVIDENCE_CREATE,
      PERMISSIONS.WORKFLOW_VIEW,
      PERMISSIONS.AUDIT_VIEW,
      PERMISSIONS.USERS_VIEW,
      // safety.view / safety.emergency_view are the RESPONDER console feeds,
      // not personal safety, so they are deliberately not hers either.
      PERMISSIONS.SAFETY_VIEW,
      PERMISSIONS.EMERGENCY_VIEW,
    ]) {
      expect(perms).not.toContain(internal);
    }
  });

  test('WOMEN_USER cannot approve workflow', () => {
    const perms = ROLE_PERMISSIONS[ROLES.WOMEN_USER];
    expect(perms).not.toContain(PERMISSIONS.WORKFLOW_APPROVE);
    expect(perms).not.toContain(PERMISSIONS.WORKFLOW_REJECT);
  });

  test('READ_ONLY_OFFICER has minimal permissions', () => {
    const perms = ROLE_PERMISSIONS[ROLES.READ_ONLY_OFFICER];
    expect(perms).toContain(PERMISSIONS.CASES_VIEW);
    expect(perms).toContain(PERMISSIONS.DOCUMENTS_VIEW);
    expect(perms).not.toContain(PERMISSIONS.CASES_CREATE);
    expect(perms).not.toContain(PERMISSIONS.DOCUMENTS_UPLOAD);
  });

  test('all permission values follow dot notation', () => {
    Object.values(PERMISSIONS).forEach((perm) => {
      // Namespaced permissions may use multiple dotted segments
      // (e.g. forensic.request.create).
      expect(perm).toMatch(/^[a-z]+(?:\.[a-z_]+)+$/);
    });
  });

  test('role hierarchy is consistent', () => {
    expect(ROLE_HIERARCHY[ROLES.SUPER_ADMIN]).toBeGreaterThan(ROLE_HIERARCHY[ROLES.SUPER_OFFICER]);
    expect(ROLE_HIERARCHY[ROLES.SUPER_OFFICER]).toBeGreaterThan(ROLE_HIERARCHY[ROLES.SENIOR_OFFICER]);
    expect(ROLE_HIERARCHY[ROLES.SENIOR_OFFICER]).toBeGreaterThan(ROLE_HIERARCHY[ROLES.INVESTIGATION_OFFICER]);
  });

  test('permissions are arrays of strings', () => {
    Object.entries(ROLE_PERMISSIONS).forEach(([role, perms]) => {
      expect(Array.isArray(perms)).toBe(true);
      perms.forEach((perm) => {
        expect(typeof perm).toBe('string');
      });
    });
  });
});
