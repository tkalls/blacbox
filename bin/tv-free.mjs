#!/usr/bin/env node
// Exits non-zero when someone may be watching, so scripts that open apps on the TV stop first.
import { connect } from '../src/tv.mjs';
import { checkScreenChange } from '../src/guard.mjs';
import { readConfig } from '../src/config.mjs';

const tv = await connect();
try {
  const s = await tv.status();
  const g = checkScreenChange({ power: s.power, appId: s.appId, watching: readConfig().watching });
  if (!g.ok) { console.error(`Not opening anything: ${g.reason}`); process.exitCode = 1; }
} finally { tv.close(); }
