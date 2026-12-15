const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

process.env.NODE_ENV = 'test';

const Ticket = require('../src/models/Ticket');
const { seedTickets } = require('../seed/seed');
const {
  STATUSES,
  ROLES,
  HISTORY_TYPES,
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

describe('Module 2 — Ticket Model & Seed', () => {
  it('uses a single "tickets" collection and creates required indexes', async () => {
    expect(Ticket.collection.collectionName).toBe('tickets');
    const indexes = await Ticket.collection.indexes();
    const indexNames = indexes.map((idx) => idx.name);

    expect(indexNames).toEqual(
      expect.arrayContaining([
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

  it('generates sequential IT-XXXX ticketNumbers without a counters collection', async () => {
    const first = await Ticket.createWithSequentialNumber({
      category: 'Hardware',
      title: 'Monitor flickering on HDMI',
    });
    const second = await Ticket.createWithSequentialNumber({
      requesterName: '   ',
      category: 'Software',
      title: 'Excel freezes on pivot refresh',
    });

    expect(first.ticketNumber).toBe('IT-0001');
    expect(first.requesterName).toBe(DEFAULT_REQUESTER_NAME);
    expect(first.priority).toBeNull();
    expect(first.assignee).toBeNull();
    expect(first.status).toBe(STATUSES.NEW);
    expect(second.ticketNumber).toBe('IT-0002');
    expect(second.requesterName).toBe(DEFAULT_REQUESTER_NAME);
  });

  it('handles concurrent creates via unique index + retry without duplicates', async () => {
    const created = await Promise.all([
      Ticket.createWithSequentialNumber({ category: 'Network', title: 'Concurrent ticket A' }),
      Ticket.createWithSequentialNumber({ category: 'Network', title: 'Concurrent ticket B' }),
      Ticket.createWithSequentialNumber({ category: 'Network', title: 'Concurrent ticket C' }),
    ]);

    const numbers = created.map((t) => t.ticketNumber).sort();
    expect(numbers).toEqual(['IT-0001', 'IT-0002', 'IT-0003']);
  });

  it('rejects invalid documents with readable validation messages', async () => {
    const invalid = new Ticket({
      category: 'InvalidCategory',
      title: '   ',
      description: 'x'.repeat(2001),
      claimedUrgency: 'Ultra',
      priority: 'P0',
      assignee: 'Unknown Tech',
      comments: [{ author: 'Bob', role: ROLES.STAFF, text: 'a'.repeat(1001) }],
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
      createdAt: tenDaysAgo,
    });

    expect(openTicket.isOpen).toBe(true);
    expect(openTicket.ageMs).toBeGreaterThanOrEqual(10 * 24 * 60 * 60 * 1000 - 2000);
  });

  it('enforces append-only history at the schema level', async () => {
    const ticket = await Ticket.createWithSequentialNumber({
      category: 'Software',
      title: 'VPN client crashes',
      history: [
        {
          type: HISTORY_TYPES.CREATED,
          by: 'Sam',
          at: new Date(),
          from: null,
          to: STATUSES.NEW,
          reason: null,
        },
      ],
    });

    // Appending a new entry is allowed
    ticket.appendHistory({
      type: HISTORY_TYPES.ASSIGNED,
      by: TECHNICIAN_NAMES[0],
      at: new Date(),
      from: null,
      to: TECHNICIAN_NAMES[1],
      reason: null,
    });
    await expect(ticket.save()).resolves.toBeDefined();

    // Modifying an existing entry is rejected
    ticket.history[0].by = 'Tampered User';
    await expect(ticket.save()).rejects.toThrow(/append-only/i);

    // Query-level modification of history is rejected
    await expect(
      Ticket.updateOne({ _id: ticket._id }, { $set: { 'history.0.by': 'Tampered' } })
    ).rejects.toThrow(/append-only/i);
  });

  it('seeds ~25 tickets idempotently and supports --reset', async () => {
    const firstRun = await seedTickets({ reset: false });
    expect(firstRun.skipped).toBe(false);
    expect(firstRun.insertedCount).toBe(25);

    const countAfterFirst = await Ticket.countDocuments();
    expect(countAfterFirst).toBe(25);

    // Second run without reset is a no-op
    const secondRun = await seedTickets({ reset: false });
    expect(secondRun.skipped).toBe(true);
    expect(secondRun.insertedCount).toBe(0);
    expect(await Ticket.countDocuments()).toBe(25);

    // Reset clears and re-inserts 25 sample tickets with mixed ages & unassigned
    const resetRun = await seedTickets({ reset: true });
    expect(resetRun.skipped).toBe(false);
    expect(resetRun.insertedCount).toBe(25);

    const unassignedCount = await Ticket.countDocuments({ assignee: null });
    const oldOpenTickets = await Ticket.find({
      status: { $ne: STATUSES.RESOLVED },
      createdAt: { $lte: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000) },
    });
    expect(unassignedCount).toBeGreaterThan(0);
    expect(oldOpenTickets.length).toBeGreaterThan(0);
  });
});
