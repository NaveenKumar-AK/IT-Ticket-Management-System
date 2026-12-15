const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

process.env.NODE_ENV = 'test';

const Ticket = require('../src/models/Ticket');
const { seedTickets } = require('../seed/seed');
const { migrateUnassignedTickets } = require('../seed/migrate-unassigned');
const {
  STATUSES,
  OPEN_STATUSES,
  ROLES,
  HISTORY_TYPES,
  ASSIGNMENT_METHODS,
  TECHNICIAN_NAMES,
  DEFAULT_REQUESTER_NAME,
} = require('../src/config/constants');

let mongoServer;

jest.setTimeout(60000);

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
  await Ticket.init();
});

afterEach(async () => {
  await Ticket.deleteMany({});
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongoServer) {
    await mongoServer.stop();
  }
});

describe('Module 2 / CR-01 — Ticket Model, Seed & Migration', () => {
  it('uses a single "tickets" collection and creates required indexes including sequence', async () => {
    expect(Ticket.collection.collectionName).toBe('tickets');
    const indexes = await Ticket.collection.indexes();
    const indexNames = indexes.map((idx) => idx.name);

    expect(indexNames).toEqual(
      expect.arrayContaining([
        'sequence_1',
        'ticketNumber_1',
        'status_1',
        'assignee_1',
        'createdAt_-1',
        'status_1_assignee_1',
        'resolvedAt_1',
        'title_text_requesterName_text',
      ])
    );
  });

  it('derives IT-XXXX ticketNumber from numeric sequence without a counters collection', async () => {
    const first = await Ticket.createWithSequentialNumber({
      category: 'Hardware',
      title: 'Monitor flickering on HDMI',
      assignee: TECHNICIAN_NAMES[0],
    });
    const second = await Ticket.createWithSequentialNumber({
      requesterName: '   ',
      category: 'Software',
      title: 'Excel freezes on pivot refresh',
      assignee: TECHNICIAN_NAMES[1],
    });

    expect(first.sequence).toBe(1);
    expect(first.ticketNumber).toBe('IT-0001');
    expect(first.requesterName).toBe(DEFAULT_REQUESTER_NAME);
    expect(first.priority).toBeNull();
    expect(first.status).toBe(STATUSES.NEW);

    expect(second.sequence).toBe(2);
    expect(second.ticketNumber).toBe('IT-0002');
    expect(second.requesterName).toBe(DEFAULT_REQUESTER_NAME);
  });

  it('rejects invalid documents with readable validation messages', async () => {
    const invalid = new Ticket({
      category: 'InvalidCategory',
      title: '   ',
      description: 'x'.repeat(2001),
      claimedUrgency: 'Ultra',
      priority: 'P0',
      assignee: 'Unknown Tech',
      comments: [{ author: 'Bob', role: ROLES.EMPLOYEE, text: 'a'.repeat(1001) }],
    });

    let err;
    try {
      await invalid.validate();
    } catch (caught) {
      err = caught;
    }

    expect(err).toBeDefined();
    expect(err.name).toBe('ValidationError');
    expect(err.errors.category.message).toMatch(/Category must be one of/);
    expect(err.errors.title.message).toMatch(/Title/);
    expect(err.errors.description.message).toMatch(/2000/);
    expect(err.errors.claimedUrgency.message).toMatch(/Claimed urgency/);
    expect(err.errors.priority.message).toMatch(/Priority must be null/);
    expect(err.errors.assignee.message).toMatch(/Assignee must be null/);
    expect(err.errors['comments.0.text'].message).toMatch(/1000/);
  });

  it('enforces conditional validation when status is Resolved', async () => {
    const missingNote = new Ticket({
      category: 'Printer',
      title: 'Paper jam on 2nd floor',
      status: STATUSES.RESOLVED,
      resolutionNote: 'Fixed',
    });

    let err;
    try {
      await missingNote.validate();
    } catch (caught) {
      err = caught;
    }

    expect(err).toBeDefined();
    expect(err.errors.resolutionNote.message).toMatch(/at least 10 characters/);
    expect(err.errors.resolvedAt.message).toMatch(/resolvedAt/);

    const validResolved = await Ticket.createWithSequentialNumber({
      category: 'Printer',
      title: 'Paper jam on 2nd floor',
      status: STATUSES.RESOLVED,
      assignee: TECHNICIAN_NAMES[0],
      priority: 'Low',
      resolutionNote: 'Cleared jammed rollers and ran calibration sheet.',
      resolvedAt: new Date(),
    });

    expect(validResolved.isOpen).toBe(false);
  });

  it('computes virtuals isOpen and ageMs accurately', async () => {
    const tenDaysAgo = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
    const openTicket = await Ticket.createWithSequentialNumber({
      category: 'Email/Accounts',
      title: 'Password expired',
      status: STATUSES.REOPENED,
      assignee: TECHNICIAN_NAMES[0],
      createdAt: tenDaysAgo,
    });

    expect(openTicket.isOpen).toBe(true);
    expect(openTicket.ageMs).toBeGreaterThanOrEqual(10 * 24 * 60 * 60 * 1000 - 2000);
  });

  it('enforces append-only history at the schema level', async () => {
    const ticket = await Ticket.createWithSequentialNumber({
      category: 'Software',
      title: 'VPN client crashes',
      assignee: TECHNICIAN_NAMES[0],
      history: [
        {
          type: HISTORY_TYPES.CREATED,
          by: 'Sam',
          at: new Date(),
          from: null,
          to: STATUSES.NEW,
          reason: null,
        },
        {
          type: HISTORY_TYPES.AUTO_ASSIGNED,
          by: 'system',
          at: new Date(),
          from: null,
          to: TECHNICIAN_NAMES[0],
          method: ASSIGNMENT_METHODS.ROUND_ROBIN,
          reason: null,
        },
      ],
    });

    ticket.appendHistory({
      type: HISTORY_TYPES.TRANSFERRED,
      by: TECHNICIAN_NAMES[0],
      at: new Date(),
      from: TECHNICIAN_NAMES[0],
      to: TECHNICIAN_NAMES[1],
      reason: 'Routing software ticket to Priya Nair',
    });
    await expect(ticket.save()).resolves.toBeDefined();

    ticket.history[0].by = 'Tampered User';
    await expect(ticket.save()).rejects.toThrow(/append-only/i);

    await expect(
      Ticket.updateOne({ _id: ticket._id }, { $set: { 'history.0.by': 'Tampered' } })
    ).rejects.toThrow(/append-only/i);
  });

  it('seeds 25 round-robin + transferred tickets with zero unassigned open tickets by default', async () => {
    const firstRun = await seedTickets({ reset: false });
    expect(firstRun.skipped).toBe(false);
    expect(firstRun.insertedCount).toBe(25);

    const secondRun = await seedTickets({ reset: false });
    expect(secondRun.skipped).toBe(true);

    const resetRun = await seedTickets({ reset: true });
    expect(resetRun.insertedCount).toBe(25);

    const unassignedOpen = await Ticket.countDocuments({
      status: { $in: OPEN_STATUSES },
      assignee: null,
    });
    const transferredCount = await Ticket.countDocuments({
      'history.type': HISTORY_TYPES.TRANSFERRED,
    });
    const oldOpenTickets = await Ticket.countDocuments({
      status: { $in: OPEN_STATUSES },
      createdAt: { $lte: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000) },
    });

    expect(unassignedOpen).toBe(0);
    expect(transferredCount).toBeGreaterThan(0);
    expect(oldOpenTickets).toBeGreaterThan(0);
  });

  it('migrates legacy unassigned open tickets round-robin in createdAt order idempotently', async () => {
    await seedTickets({ reset: true, includeLegacy: true });

    // Add two more legacy unassigned open tickets at different ages
    await Ticket.create({
      sequence: 27,
      ticketNumber: 'IT-0027',
      category: 'Hardware',
      title: 'Legacy ticket older',
      status: STATUSES.NEW,
      assignee: null,
      createdAt: new Date(Date.now() - 25 * 24 * 60 * 60 * 1000),
    });
    await Ticket.create({
      sequence: 28,
      ticketNumber: 'IT-0028',
      category: 'Network',
      title: 'Legacy ticket newer',
      status: STATUSES.IN_PROGRESS,
      assignee: null,
      createdAt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000),
    });

    // Dry run makes zero DB modifications
    const dryRun = await migrateUnassignedTickets({ dryRun: true });
    expect(dryRun.dryRun).toBe(true);
    expect(dryRun.found).toBe(3);
    expect(dryRun.updatedCount).toBe(0);
    expect(dryRun.assignments).toEqual([
      { ticketNumber: 'IT-0027', to: TECHNICIAN_NAMES[0] },
      { ticketNumber: 'IT-0026', to: TECHNICIAN_NAMES[1] },
      { ticketNumber: 'IT-0028', to: TECHNICIAN_NAMES[2] },
    ]);

    // Real run assigns all 3 in createdAt order
    const run1 = await migrateUnassignedTickets({ dryRun: false });
    expect(run1.found).toBe(3);
    expect(run1.updatedCount).toBe(3);

    const remainingUnassigned = await Ticket.countDocuments({
      status: { $in: OPEN_STATUSES },
      assignee: null,
    });
    expect(remainingUnassigned).toBe(0);

    // Second run is idempotent
    const run2 = await migrateUnassignedTickets({ dryRun: false });
    expect(run2.found).toBe(0);
    expect(run2.updatedCount).toBe(0);
  });
});
