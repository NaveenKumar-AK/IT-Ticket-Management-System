/**
 * Pure round-robin technician picker.
 * @param {number} sequence - Positive 1-based ticket sequence integer.
 * @param {ReadonlyArray<object|string>} technicians - Non-empty list of technicians.
 * @returns {object|string} Selected technician entry for the sequence.
 */
function pickTechnician(sequence, technicians) {
  if (!Array.isArray(technicians) || technicians.length === 0) {
    throw new Error('Cannot pick technician from an empty technician list');
  }

  if (!Number.isInteger(sequence) || sequence < 1) {
    throw new Error('Sequence must be a positive integer starting at 1');
  }

  const index = (sequence - 1) % technicians.length;
  return technicians[index];
}

module.exports = {
  pickTechnician,
};
