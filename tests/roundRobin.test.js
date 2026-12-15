const { pickTechnician } = require('../src/services/roundRobin');
const { TECHNICIANS } = require('../src/config/constants');

describe('CR-01 — roundRobin.pickTechnician', () => {
  it('assigns sequences 1..10 in strict round-robin wrap-around order', () => {
    const names = [];
    for (let seq = 1; seq <= 10; seq += 1) {
      names.push(pickTechnician(seq, TECHNICIANS).name);
    }

    const [t1, t2, t3, t4] = TECHNICIANS.map((t) => t.name);
    expect(names).toEqual([t1, t2, t3, t4, t1, t2, t3, t4, t1, t2]);
  });

  it('throws on an empty technician list or invalid sequence', () => {
    expect(() => pickTechnician(1, [])).toThrow(/empty/i);
    expect(() => pickTechnician(1, null)).toThrow(/empty/i);
    expect(() => pickTechnician(0, TECHNICIANS)).toThrow(/positive integer/i);
    expect(() => pickTechnician(-2, TECHNICIANS)).toThrow(/positive integer/i);
    expect(() => pickTechnician(1.5, TECHNICIANS)).toThrow(/positive integer/i);
  });
});
