const env = require('../src/config/env');
const { connectDB, disconnectDB } = require('../src/config/db');
const Ticket = require('../src/models/Ticket');
const { pickTechnician } = require('../src/services/roundRobin');
const {
  STATUSES,
  ROLES,
  HISTORY_TYPES,
  ASSIGNMENT_METHODS,
  TECHNICIANS,
} = require('../src/config/constants');

const [MANAGER_TECH, TECH_TWO, TECH_THREE] = TECHNICIANS;

/**
 * Computes a UTC Date offset by days and hours from a reference timestamp.
 * @param {Date} now - Reference time.
 * @param {number} daysAgo - Number of days in the past.
 * @param {number} [hoursAgo=0] - Additional hours in the past.
 * @returns {Date}
 */
function ago(now, daysAgo, hoursAgo = 0) {
  const ms = (daysAgo * 24 + hoursAgo) * 60 * 60 * 1000;
  return new Date(now.getTime() - ms);
}

/**
 * Builds 25 realistic sample IT helpdesk tickets with sequential sequences,
 * strict round-robin initial auto-assignment, several transferred tickets with notes,
 * and zero unassigned open tickets (unless includeLegacy is enabled).
 * @param {Date} [now=new Date()] - Reference clock for deterministic tests.
 * @param {{ includeLegacy?: boolean }} [options]
 * @returns {Array<object>}
 */
function buildSampleTickets(now = new Date(), { includeLegacy = false } = {}) {
  const specs = [
    {
      requesterName: 'Neha Kapoor',
      category: 'Network',
      title: 'Office VPN drops every 15 minutes on macOS Sequoia',
      description: 'WireGuard tunnel disconnects during client calls from home Wi-Fi.',
      claimedUrgency: 'High',
      priority: 'High',
      status: STATUSES.IN_PROGRESS,
      daysAgo: 14,
      comments: [
        { author: 'Neha Kapoor', role: ROLES.EMPLOYEE, text: 'Happens on both home fiber and mobile hotspot.', hoursOffset: 2 },
        { author: MANAGER_TECH.name, role: ROLES.TECHNICIAN, text: 'Checked gateway logs; testing new MTU profile with you today.', hoursOffset: 48 },
      ],
    },
    {
      requesterName: 'Rohan Deshmukh',
      category: 'Hardware',
      title: 'ThinkPad battery swollen and trackpad lifted',
      description: 'Bottom chassis is bulging slightly near the trackpad.',
      claimedUrgency: 'Critical',
      priority: 'Critical',
      status: STATUSES.IN_PROGRESS,
      transferTo: TECH_THREE.name,
      transferNote: 'Hardware warranty replacement handled by Marcus Chen in hardware bench.',
      daysAgo: 12,
      comments: [
        { author: TECH_THREE.name, role: ROLES.TECHNICIAN, text: 'Issued spare loaner laptop; Lenovo RMA dispatched.', hoursOffset: 6 },
      ],
    },
    {
      requesterName: 'Anonymous',
      category: 'Access/Permissions',
      title: 'Need read access to Q4-Finance-Share folder',
      description: 'Joined finance audit team this week and cannot open shared drive.',
      claimedUrgency: 'Medium',
      priority: null,
      status: STATUSES.NEW,
      daysAgo: 11,
      comments: [],
    },
    {
      requesterName: 'Sanya Verma',
      category: 'Email/Accounts',
      title: 'Shared mailbox support@company.com not syncing in Outlook',
      description: 'New replies from customers are missing in desktop Outlook since Monday.',
      claimedUrgency: 'High',
      priority: 'High',
      status: STATUSES.REOPENED,
      transferTo: TECH_TWO.name,
      transferNote: 'Transferring Outlook Modern Auth profile rebuild to Priya Nair.',
      reopenCount: 1,
      reopenReason: 'Sync stopped again after Outlook auto-updated overnight',
      resolutionNote: 'Cleared local OST cache and re-added automapped shared mailbox.',
      daysAgo: 15,
      resolvedDaysAgo: 4,
      comments: [
        { author: TECH_TWO.name, role: ROLES.TECHNICIAN, text: 'Rebuilding Outlook profile with Modern Auth enabled.', hoursOffset: 3 },
      ],
    },
    {
      requesterName: 'Kabir Malhotra',
      category: 'Printer',
      title: '3rd Floor Canon printer stuck on spooling queue',
      description: 'Print jobs sit in queue indefinitely for all sales team laptops.',
      claimedUrgency: 'Medium',
      priority: 'Medium',
      status: STATUSES.IN_PROGRESS,
      transferTo: TECH_THREE.name,
      transferNote: 'Floor printer hardware servicing routed to Marcus Chen.',
      daysAgo: 10,
      comments: [
        { author: TECH_THREE.name, role: ROLES.TECHNICIAN, text: 'Cleared corrupt PDF job; monitoring firmware print server.', hoursOffset: 12 },
      ],
    },
    {
      requesterName: 'Meera Iyer',
      category: 'Software',
      title: 'Figma desktop app crashes on export to PDF',
      description: 'App freezes whenever exporting multi-page pitch deck.',
      claimedUrgency: 'Medium',
      priority: null,
      status: STATUSES.NEW,
      daysAgo: 6,
      comments: [],
    },
    {
      requesterName: 'Vikram Joshi',
      category: 'Access/Permissions',
      title: 'GitHub org SSO prompt loops after password reset',
      description: 'Clicking Authorize redirects back to login screen repeatedly.',
      claimedUrgency: 'Critical',
      priority: 'Critical',
      status: STATUSES.RESOLVED,
      resolutionNote: 'Reset SAML session token and re-synced Okta group membership.',
      daysAgo: 8,
      resolvedDaysAgo: 1,
      comments: [
        { author: MANAGER_TECH.name, role: ROLES.TECHNICIAN, text: 'Verified SAML assertion now succeeds.', hoursOffset: 4 },
      ],
    },
    {
      requesterName: 'Ananya Rao',
      category: 'Hardware',
      title: 'USB-C dock not driving dual 4K monitors',
      description: 'Second DisplayPort monitor stays black after waking from sleep.',
      claimedUrgency: 'Low',
      priority: 'Low',
      status: STATUSES.RESOLVED,
      transferTo: TECH_THREE.name,
      transferNote: 'Docking station swap and cable replacement handled by Marcus.',
      resolutionNote: 'Updated Dell dock DisplayLink firmware and replaced faulty DP cable.',
      daysAgo: 9,
      resolvedDaysAgo: 2,
      comments: [],
    },
    {
      requesterName: 'Devansh Kulkarni',
      category: 'Software',
      title: 'VS Code SSH remote extension fails with permission denied',
      description: 'Staging bastion key rejected after laptop migration.',
      claimedUrgency: 'High',
      priority: 'High',
      status: STATUSES.IN_PROGRESS,
      transferTo: TECH_TWO.name,
      transferNote: 'Bastion SSH key provisioning transferred to Priya Nair.',
      daysAgo: 5,
      comments: [
        { author: TECH_TWO.name, role: ROLES.TECHNICIAN, text: 'Added new Ed25519 public key to bastion authorized_keys.', hoursOffset: 5 },
      ],
    },
    {
      requesterName: 'Pooja Sharma',
      category: 'Email/Accounts',
      title: 'MFA authenticator lost after phone upgrade',
      description: 'Switched phones and locked out of Microsoft 365 account.',
      claimedUrgency: 'Critical',
      priority: 'High',
      status: STATUSES.RESOLVED,
      resolutionNote: 'Verified employee ID via video call and reset MFA registration.',
      daysAgo: 4,
      resolvedDaysAgo: 0,
      comments: [
        { author: 'Pooja Sharma', role: ROLES.EMPLOYEE, text: 'Thank you, back in my email now!', hoursOffset: 2 },
      ],
    },
    {
      requesterName: 'Siddharth Bose',
      category: 'Network',
      title: 'Conference room B Wi-Fi dead zone during all-hands',
      description: 'Signal drops to 1 bar whenever more than 10 people enter Room B.',
      claimedUrgency: 'Medium',
      priority: 'Medium',
      status: STATUSES.NEW,
      daysAgo: 4,
      comments: [],
    },
    {
      requesterName: 'Tanya Gupta',
      category: 'Other',
      title: 'Need ergonomic vertical mouse for wrist strain',
      description: 'HR approved ergonomic peripheral request; awaiting IT issue.',
      claimedUrgency: 'Low',
      priority: null,
      status: STATUSES.NEW,
      daysAgo: 3,
      comments: [],
    },
    {
      requesterName: 'Arjun Menon',
      category: 'Software',
      title: 'Docker Desktop license seat expired notification',
      description: 'Prompting for paid subscription on build workstation.',
      claimedUrgency: 'High',
      priority: 'High',
      status: STATUSES.RESOLVED,
      transferTo: TECH_TWO.name,
      transferNote: 'Docker license seat administration handled by Priya Nair.',
      resolutionNote: 'Updated pooled team seat in Docker Admin and refreshed SSO login.',
      daysAgo: 7,
      resolvedDaysAgo: 1,
      comments: [],
    },
    {
      requesterName: 'Kiran Patel',
      category: 'Printer',
      title: 'Need scanner configured to email PDFs to accounting',
      description: '2nd floor MFP scan-to-email returns SMTP auth error.',
      claimedUrgency: 'Medium',
      priority: 'Medium',
      status: STATUSES.REOPENED,
      transferTo: TECH_THREE.name,
      transferNote: 'Physical MFP admin panel reconfiguration transferred to Marcus.',
      reopenCount: 1,
      reopenReason: 'Large multi-page scans over 10MB are still bouncing',
      resolutionNote: 'Updated SMTP relay app password on MFP admin console.',
      daysAgo: 13,
      resolvedDaysAgo: 5,
      comments: [
        { author: 'Kiran Patel', role: ROLES.EMPLOYEE, text: '2-page scans work, 15-page contracts bounce.', hoursOffset: 1 },
      ],
    },
    {
      requesterName: 'Nisha Reddy',
      category: 'Access/Permissions',
      title: 'Jira project admin permission for Mobile Squad board',
      description: 'Need permission to configure sprint workflows for new squad.',
      claimedUrgency: 'Medium',
      priority: 'Low',
      status: STATUSES.RESOLVED,
      transferTo: MANAGER_TECH.name,
      transferNote: 'Admin group elevation requires manager sign-off by Alex Rivera.',
      resolutionNote: 'Granted Project Administrator role after engineering lead approval.',
      daysAgo: 16,
      resolvedDaysAgo: 14,
      comments: [],
    },
    {
      requesterName: 'Harsh Vardhan',
      category: 'Hardware',
      title: 'Headset mic static on Google Meet calls',
      description: 'Teammates hear loud crackling whenever boom mic moves.',
      claimedUrgency: 'Medium',
      priority: null,
      status: STATUSES.NEW,
      daysAgo: 2,
      comments: [],
    },
    {
      requesterName: 'Divya Krishnan',
      category: 'Email/Accounts',
      title: 'Create onboarding email alias for marketing intern',
      description: 'New intern starts Monday; needs Google Workspace & Slack invite.',
      claimedUrgency: 'Medium',
      priority: 'Medium',
      status: STATUSES.IN_PROGRESS,
      daysAgo: 2,
      comments: [
        { author: TECH_TWO.name, role: ROLES.TECHNICIAN, text: 'Workspace account provisioned; scheduling welcome credentials.', hoursOffset: 4 },
      ],
    },
    {
      requesterName: 'Pranav Nair',
      category: 'Network',
      title: 'Static IP reservation for QA device lab router',
      description: 'Need DHCP reservation in VLAN 30 for automated test rack.',
      claimedUrgency: 'Low',
      priority: 'Low',
      status: STATUSES.RESOLVED,
      transferTo: MANAGER_TECH.name,
      transferNote: 'Core VLAN 30 DHCP change transferred to Alex Rivera.',
      resolutionNote: 'Bound MAC address to 10.30.4.50 on core DHCP server and documented.',
      daysAgo: 35,
      resolvedDaysAgo: 33,
      comments: [],
    },
    {
      requesterName: 'Shreya Chatterjee',
      category: 'Software',
      title: 'Adobe Acrobat Pro activation prompt on Windows 11',
      description: 'Asking to sign in with personal account instead of org license.',
      claimedUrgency: 'Low',
      priority: 'Low',
      status: STATUSES.RESOLVED,
      transferTo: TECH_TWO.name,
      transferNote: 'Enterprise Adobe license console managed by Priya Nair.',
      resolutionNote: 'Cleared Adobe credential cache and activated Enterprise Named User license.',
      daysAgo: 22,
      resolvedDaysAgo: 20,
      comments: [],
    },
    {
      requesterName: 'Gaurav Bansal',
      category: 'Hardware',
      title: 'MacBook Pro M3 USB-C port loose on left side',
      description: 'External SSD disconnects if cable is nudged slightly.',
      claimedUrgency: 'Medium',
      priority: 'Medium',
      status: STATUSES.IN_PROGRESS,
      transferTo: TECH_THREE.name,
      transferNote: 'AppleCare depot inspection handled by Marcus Chen.',
      daysAgo: 1,
      comments: [],
    },
    {
      requesterName: 'Ishita Sen',
      category: 'Access/Permissions',
      title: 'AWS read-only billing console access for Ops',
      description: 'Monthly cloud cost reconciliation requires Cost Explorer view.',
      claimedUrgency: 'Low',
      priority: null,
      status: STATUSES.NEW,
      daysAgo: 1,
      comments: [],
    },
    {
      requesterName: 'Manish Tiwari',
      category: 'Other',
      title: 'Relocate desk docking station to Bay 14',
      description: 'Moving seating bays on Friday afternoon; need monitor arm moved.',
      claimedUrgency: 'Low',
      priority: 'Low',
      status: STATUSES.RESOLVED,
      transferTo: TECH_THREE.name,
      transferNote: 'Physical desk bay move routed to Marcus Chen.',
      resolutionNote: 'Re-mounted dual monitor arm and verified Ethernet drop in Bay 14.',
      daysAgo: 6,
      resolvedDaysAgo: 2,
      comments: [],
    },
    {
      requesterName: 'Ritu Agarwal',
      category: 'Software',
      title: 'Slack notifications delayed by 10+ minutes on Windows',
      description: 'Desktop notifications arrive in batches only when window focused.',
      claimedUrgency: 'Medium',
      priority: null,
      status: STATUSES.NEW,
      daysAgo: 0,
      comments: [],
    },
    {
      requesterName: 'Varun Khanna',
      category: 'Network',
      title: 'Guest Wi-Fi portal certificate warning on iPad',
      description: 'Visiting client sees untrusted cert prompt on captive portal.',
      claimedUrgency: 'High',
      priority: 'High',
      status: STATUSES.IN_PROGRESS,
      transferTo: MANAGER_TECH.name,
      transferNote: 'Escalated SSL cert renewal on Aruba controller to Alex Rivera.',
      daysAgo: 4,
      comments: [
        { author: MANAGER_TECH.name, role: ROLES.TECHNICIAN, text: 'Renewing wildcard cert and pushing to controller.', hoursOffset: 6 },
      ],
    },
    {
      requesterName: 'Anonymous',
      category: 'Printer',
      title: 'Toner low warning on HR confidential printer',
      description: 'Black toner cartridge at 5%; streaks appearing on offer letters.',
      claimedUrgency: 'Low',
      priority: 'Low',
      status: STATUSES.RESOLVED,
      transferTo: TECH_THREE.name,
      transferNote: 'Toner replacement and calibration handled by Marcus Chen.',
      resolutionNote: 'Replaced black toner cartridge and ran print drum calibration page.',
      daysAgo: 5,
      resolvedDaysAgo: 3,
      comments: [],
    },
  ];

  const tickets = specs.map((spec, idx) => {
    const sequence = idx + 1;
    const ticketNumber = Ticket.formatTicketNumber(sequence);
    const initialTech = pickTechnician(sequence, TECHNICIANS).name;
    const finalAssignee = spec.transferTo && spec.transferTo !== initialTech
      ? spec.transferTo
      : initialTech;

    const createdAt = ago(now, spec.daysAgo, 3);
    const history = [
      {
        type: HISTORY_TYPES.CREATED,
        by: spec.requesterName,
        at: createdAt,
        from: null,
        to: STATUSES.NEW,
        method: null,
        reason: null,
      },
      {
        type: HISTORY_TYPES.AUTO_ASSIGNED,
        by: 'system',
        at: createdAt,
        from: null,
        to: initialTech,
        method: ASSIGNMENT_METHODS.ROUND_ROBIN,
        reason: null,
      },
    ];

    if (finalAssignee !== initialTech) {
      history.push({
        type: HISTORY_TYPES.TRANSFERRED,
        by: initialTech,
        at: new Date(createdAt.getTime() + 30 * 60 * 1000),
        from: initialTech,
        to: finalAssignee,
        method: null,
        reason: spec.transferNote,
      });
    }

    if (spec.priority) {
      history.push({
        type: HISTORY_TYPES.PRIORITY_CHANGED,
        by: finalAssignee,
        at: new Date(createdAt.getTime() + 90 * 60 * 1000),
        from: null,
        to: spec.priority,
        method: null,
        reason: null,
      });
    }

    if (spec.status !== STATUSES.NEW) {
      history.push({
        type: HISTORY_TYPES.STATUS_CHANGED,
        by: finalAssignee,
        at: new Date(createdAt.getTime() + 2 * 60 * 60 * 1000),
        from: STATUSES.NEW,
        to: STATUSES.IN_PROGRESS,
        method: null,
        reason: null,
      });
    }

    const resolvedAt =
      spec.resolvedDaysAgo !== undefined ? ago(now, spec.resolvedDaysAgo, 1) : null;

    if (spec.status === STATUSES.RESOLVED || spec.status === STATUSES.REOPENED) {
      history.push({
        type: HISTORY_TYPES.STATUS_CHANGED,
        by: finalAssignee,
        at: resolvedAt || ago(now, 1, 2),
        from: STATUSES.IN_PROGRESS,
        to: STATUSES.RESOLVED,
        method: null,
        reason: spec.resolutionNote,
      });
    }

    if (spec.status === STATUSES.REOPENED) {
      history.push({
        type: HISTORY_TYPES.STATUS_CHANGED,
        by: finalAssignee,
        at: ago(now, Math.max(0, (spec.resolvedDaysAgo || 2) - 1), 0),
        from: STATUSES.RESOLVED,
        to: STATUSES.REOPENED,
        method: null,
        reason: spec.reopenReason || 'Issue recurred after fix',
      });
    }

    const comments = (spec.comments || []).map((c) => {
      const commentTime = new Date(createdAt.getTime() + c.hoursOffset * 60 * 60 * 1000);
      history.push({
        type: HISTORY_TYPES.COMMENTED,
        by: c.author,
        at: commentTime,
        from: null,
        to: null,
        method: null,
        reason: null,
      });
      return {
        author: c.author,
        role: c.role,
        text: c.text,
        createdAt: commentTime,
      };
    });

    history.sort((a, b) => new Date(a.at) - new Date(b.at));

    return {
      sequence,
      ticketNumber,
      requesterName: spec.requesterName,
      category: spec.category,
      title: spec.title,
      description: spec.description,
      claimedUrgency: spec.claimedUrgency,
      priority: spec.priority,
      status: spec.status,
      assignee: finalAssignee,
      resolutionNote: spec.status === STATUSES.RESOLVED ? spec.resolutionNote : '',
      resolvedAt: spec.status === STATUSES.RESOLVED ? resolvedAt : null,
      reopenCount: spec.reopenCount || 0,
      comments,
      history,
      createdAt,
      updatedAt: history[history.length - 1].at,
    };
  });

  if (includeLegacy) {
    const legacySeq = tickets.length + 1;
    const legacyDate = ago(now, 18, 2);
    tickets.push({
      sequence: legacySeq,
      ticketNumber: Ticket.formatTicketNumber(legacySeq),
      requesterName: 'Legacy Walk-up',
      category: 'Other',
      title: 'Legacy unassigned open ticket from pre-CR-01 import',
      description: 'Created before round-robin auto-assignment was enabled.',
      claimedUrgency: 'Medium',
      priority: null,
      status: STATUSES.NEW,
      assignee: null,
      resolutionNote: '',
      resolvedAt: null,
      reopenCount: 0,
      comments: [],
      history: [
        {
          type: HISTORY_TYPES.CREATED,
          by: 'Legacy Walk-up',
          at: legacyDate,
          from: null,
          to: STATUSES.NEW,
          method: null,
          reason: null,
        },
      ],
      createdAt: legacyDate,
      updatedAt: legacyDate,
    });
  }

  return tickets;
}

/**
 * Seeds sample tickets into the database.
 * Idempotent by default; pass { reset: true } to wipe existing tickets first.
 * @param {object} [options]
 * @param {boolean} [options.reset=false] - Whether to clear existing tickets before seeding.
 * @param {boolean} [options.includeLegacy=false] - Include 1 legacy unassigned open ticket.
 * @returns {Promise<{ insertedCount: number, skipped: boolean }>}
 */
async function seedTickets({ reset = false, includeLegacy = false } = {}) {
  const existingCount = await Ticket.countDocuments();

  if (existingCount > 0 && !reset) {
    return { insertedCount: 0, skipped: true };
  }

  if (reset) {
    await Ticket.deleteMany({});
  }

  const sampleTickets = buildSampleTickets(new Date(), { includeLegacy });
  const inserted = await Ticket.insertMany(sampleTickets, {
    ordered: true,
    timestamps: false,
  });

  return { insertedCount: inserted.length, skipped: false };
}

async function runCli() {
  const reset = process.argv.includes('--reset');
  const includeLegacy = process.argv.includes('--include-legacy');
  try {
    await connectDB(env.MONGO_URI);
    const result = await seedTickets({ reset, includeLegacy });
    if (result.skipped) {
      console.log('[Seed] Existing tickets found; skipping seed. Pass --reset to reseed.');
    } else {
      console.log(
        `[Seed] Inserted ${result.insertedCount} sample tickets${reset ? ' (after reset)' : ''}${
          includeLegacy ? ' (including 1 legacy unassigned ticket)' : ''
        }.`
      );
    }
    await disconnectDB();
    process.exit(0);
  } catch (err) {
    console.error('[Seed] Failed:', err.message);
    await disconnectDB().catch(() => {});
    process.exit(1);
  }
}

if (require.main === module) {
  runCli();
}

module.exports = {
  buildSampleTickets,
  seedTickets,
};
