// Splits scripts/e2e/e2e-devices.sh's profiles into lanes, one per device, for
// E2E_PARALLEL=1: the profiles sharing a device run one after another in its
// lane, and lanes run side by side. One lane per line, tab-separated:
// <lane> <cost> <device variable> <profiles, space-separated>. The variable
// names the device of the lane's first profile (E2E_IPHONE, ...; - for an
// unknown profile). The cost is what the lane's device counts against
// E2E_MAX_BOOTED: 1 for a simulator, 2 for an emulator, which loads the Mac
// about as much as two simulators. Every Android profile shares one lane, so
// only one emulator runs at a time.
//
// Lanes come longest first (most profiles), then in the order their first
// profile was given, so the script, starting them in this order while they
// fit, starts the long ones first and the short ones fill in as others end.
//
// Usage: node scripts/e2e/lib/device-lanes.mjs <profile>...
// An unknown profile gets a lane of its own, for the script to report.

// Each profile's device: its lane, cost and variable. Every Android profile
// is in the android lane, whichever emulator it uses.
const devices = {
  iphone: ['iphone', 1, 'E2E_IPHONE'],
  ipad: ['ipad', 1, 'E2E_IPAD'],
  'ipad-landscape': ['ipad', 1, 'E2E_IPAD'],
  'ipad-windowed': ['ipad-windowed', 1, 'E2E_IPAD_WINDOWED'],
  'duo-folded': ['duo', 1, 'E2E_DUO'],
  'duo-half-open': ['duo', 1, 'E2E_DUO'],
  'duo-open': ['duo', 1, 'E2E_DUO'],
  'iphone-min': ['iphone-min', 1, 'E2E_IPHONE_MIN'],
  'fold-folded': ['android', 2, 'E2E_AVD'],
  'fold-unfolded': ['android', 2, 'E2E_AVD'],
  'android-min': ['android', 2, 'E2E_AVD_MIN'],
};

/**
 * @param {string[]} profiles
 * @returns {{ name: string, cost: number, device: string, profiles: string[] }[]}
 */
export const planLanes = profiles => {
  const lanes = new Map();
  for (const profile of profiles) {
    const [name, cost, device] = devices[profile] ?? [profile, 1, '-'];
    if (!lanes.has(name)) lanes.set(name, { name, cost, device, profiles: [] });
    lanes.get(name).profiles.push(profile);
  }
  // Array.prototype.sort is stable: equal lanes keep their first profile's
  // order.
  return [...lanes.values()].sort(
    (a, b) => b.profiles.length - a.profiles.length,
  );
};

if (import.meta.url === `file://${process.argv[1]}`) {
  for (const lane of planLanes(process.argv.slice(2))) {
    console.log(
      [lane.name, lane.cost, lane.device, lane.profiles.join(' ')].join('\t'),
    );
  }
}
