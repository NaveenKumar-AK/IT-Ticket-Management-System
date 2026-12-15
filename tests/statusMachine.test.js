const {
  getAllowedNextStatuses,
  isTransitionAllowed,
  assertTransitionAllowed,
  evaluateStatusPermission,
} = require('../src/services/statusMachine');
const {
  STATUSES,
  STATUS_LIST,
  ROLES,
  TECHNICIANS,
  HTTP_STATUS,
  ERROR_CODES,
} = require('../src/config/constants');

const VALID_PAIRS = new Set([
  `${STATUSES.NEW}->${STATUSES.IN_PROGRESS}`,
  `${STATUSES.IN_PROGRESS}->${STATUSES.RESOLVED}`,
  `${STATUSES.RESOLVED}->${STATUSES.REOPENED}`,
  `${STATUSES.REOPENED}->${STATUSES.IN_PROGRESS}`,
]);

describe('Module 7 — statusMachine unit tests', () => {
  it('enforces the full 4x4 matrix of allowed and disallowed status transitions', () => {
    for (const from of STATUS_LIST) {
      for (const to of STATUS_LIST) {
        const key = `${from}->${to}`;
        const expected = VALID_PAIRS.has(key);

        expect(isTransitionAllowed(from, to)).toBe(expected);

        if (expected) {
          expect(() => assertTransitionAllowed(from, to)).not.toThrow();
        } else {
          let caught;
          try {
            assertTransitionAllowed(from, to);
          } catch (err) {
            caught = err;
          }
          expect(caught).toBeDefined();
          expect(caught.statusCode).toBe(HTTP_STATUS.CONFLICT);
          expect(caught.code).toBe(ERROR_CODES.INVALID_TRANSITION);
          const allowedNext = getAllowedNextStatuses(from);
          expect(caught.message).toContain(allowedNext[0]);
        }
      }
    }
  });

  it('enforces role and ownership rules via evaluateStatusPermission', () => {
    const ticket = { assignee: TECHNICIANS[1].name };
    const manager = { name: TECHNICIANS[0].name, role: ROLES.TECHNICIAN, isManager: true };
    const assignee = { name: TECHNICIANS[1].name, role: ROLES.TECHNICIAN, isManager: false };
    const otherTech = { name: TECHNICIANS[2].name, role: ROLES.TECHNICIAN, isManager: false };
    const employee = { name: 'Jordan Lee', role: ROLES.EMPLOYEE, isManager: false };

    // Employees may ONLY reopen
    expect(evaluateStatusPermission(ticket, STATUSES.REOPENED, employee).allowed).toBe(true);
    expect(evaluateStatusPermission(ticket, STATUSES.IN_PROGRESS, employee).allowed).toBe(false);
    expect(evaluateStatusPermission(ticket, STATUSES.RESOLVED, employee).allowed).toBe(false);

    // Other technician cannot advance or resolve someone else's ticket
    expect(evaluateStatusPermission(ticket, STATUSES.IN_PROGRESS, otherTech).allowed).toBe(false);
    expect(evaluateStatusPermission(ticket, STATUSES.RESOLVED, otherTech).allowed).toBe(false);

    // Assignee and manager can change status
    expect(evaluateStatusPermission(ticket, STATUSES.IN_PROGRESS, assignee).allowed).toBe(true);
    expect(evaluateStatusPermission(ticket, STATUSES.RESOLVED, assignee).allowed).toBe(true);
    expect(evaluateStatusPermission(ticket, STATUSES.IN_PROGRESS, manager).allowed).toBe(true);
    expect(evaluateStatusPermission(ticket, STATUSES.RESOLVED, manager).allowed).toBe(true);
  });
});
