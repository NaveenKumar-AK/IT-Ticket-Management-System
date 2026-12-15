const {
  MS_PER_MINUTE,
  MS_PER_HOUR,
  MS_PER_DAY,
  formatTicketAgeLabel,
  computeTicketAge,
} = require('../src/utils/age');
const { STATUSES } = require('../src/config/constants');

describe('Module 5 — /utils/age.js', () => {
  const now = new Date('2026-12-15T12:00:00.000Z');

  it('formats singular and plural open ticket age labels across units', () => {
    expect(
      formatTicketAgeLabel({ status: STATUSES.NEW, createdAt: new Date(now.getTime() - 30 * 1000) }, now)
    ).toBe('raised just now');

    expect(
      formatTicketAgeLabel(
        { status: STATUSES.NEW, createdAt: new Date(now.getTime() - 1 * MS_PER_MINUTE) },
        now
      )
    ).toBe('raised 1 minute ago');

    expect(
      formatTicketAgeLabel(
        { status: STATUSES.NEW, createdAt: new Date(now.getTime() - 25 * MS_PER_MINUTE) },
        now
      )
    ).toBe('raised 25 minutes ago');

    expect(
      formatTicketAgeLabel(
        { status: STATUSES.IN_PROGRESS, createdAt: new Date(now.getTime() - 1 * MS_PER_HOUR) },
        now
      )
    ).toBe('raised 1 hour ago');

    expect(
      formatTicketAgeLabel(
        { status: STATUSES.IN_PROGRESS, createdAt: new Date(now.getTime() - 5 * MS_PER_HOUR) },
        now
      )
    ).toBe('raised 5 hours ago');

    expect(
      formatTicketAgeLabel(
        { status: STATUSES.REOPENED, createdAt: new Date(now.getTime() - 1 * MS_PER_DAY) },
        now
      )
    ).toBe('raised 1 day ago');

    expect(
      formatTicketAgeLabel(
        { status: STATUSES.REOPENED, createdAt: new Date(now.getTime() - 3 * MS_PER_DAY) },
        now
      )
    ).toBe('raised 3 days ago');
  });

  it('formats resolved ticket age as "resolved in X day(s)" instead of running age', () => {
    const createdAt = new Date(now.getTime() - 10 * MS_PER_DAY);

    expect(
      formatTicketAgeLabel(
        {
          status: STATUSES.RESOLVED,
          createdAt,
          resolvedAt: new Date(createdAt.getTime() + 4 * MS_PER_HOUR),
        },
        now
      )
    ).toBe('resolved in 0 days');

    expect(
      formatTicketAgeLabel(
        {
          status: STATUSES.RESOLVED,
          createdAt,
          resolvedAt: new Date(createdAt.getTime() + 1 * MS_PER_DAY),
        },
        now
      )
    ).toBe('resolved in 1 day');

    expect(
      formatTicketAgeLabel(
        {
          status: STATUSES.RESOLVED,
          createdAt,
          resolvedAt: new Date(createdAt.getTime() + 5 * MS_PER_DAY),
        },
        now
      )
    ).toBe('resolved in 5 days');
  });

  it('computes isOverdue using strict ageDays > threshold for open tickets only', () => {
    const exactBoundary = computeTicketAge(
      { status: STATUSES.NEW, createdAt: new Date(now.getTime() - 3 * MS_PER_DAY) },
      { now, ageingThresholdDays: 3 }
    );
    expect(exactBoundary.ageDays).toBe(3);
    expect(exactBoundary.isOverdue).toBe(false);
    expect(exactBoundary.daysOverThreshold).toBe(0);

    const justOver = computeTicketAge(
      { status: STATUSES.NEW, createdAt: new Date(now.getTime() - (3 * MS_PER_DAY + 2 * MS_PER_HOUR)) },
      { now, ageingThresholdDays: 3 }
    );
    expect(justOver.ageDays).toBeGreaterThan(3);
    expect(justOver.isOverdue).toBe(true);
    expect(justOver.daysOverThreshold).toBe(1);

    const resolvedOld = computeTicketAge(
      {
        status: STATUSES.RESOLVED,
        createdAt: new Date(now.getTime() - 20 * MS_PER_DAY),
        resolvedAt: new Date(now.getTime() - 10 * MS_PER_DAY),
      },
      { now, ageingThresholdDays: 3 }
    );
    expect(resolvedOld.isOpen).toBe(false);
    expect(resolvedOld.isOverdue).toBe(false);
    expect(resolvedOld.ageLabel).toBe('resolved in 10 days');
  });

  it('handles missing or future timestamps gracefully', () => {
    const future = computeTicketAge(
      { status: STATUSES.NEW, createdAt: new Date(now.getTime() + 60000) },
      { now, ageingThresholdDays: 3 }
    );
    expect(future.ageMs).toBe(0);
    expect(future.ageLabel).toBe('raised just now');

    const missing = computeTicketAge({ status: STATUSES.NEW }, { now });
    expect(missing.ageMs).toBe(0);
    expect(missing.isOverdue).toBe(false);
  });
});
