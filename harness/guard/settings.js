// Values guard-settings.ps1 reads too (from config.json), so the two cannot drift.
const { defaultOff: DEFAULT_OFF, frequent: FREQUENT } = require('./config.json');
// Rules that stay off unless harness-local.json lists them under "on" (mostly false alarms in normal work).
const ruleOn = (rule, opts) => (DEFAULT_OFF.includes(rule) ? (opts.on || []).includes(rule) : !(opts.off || []).includes(rule));

module.exports = { DEFAULT_OFF, FREQUENT, ruleOn };
