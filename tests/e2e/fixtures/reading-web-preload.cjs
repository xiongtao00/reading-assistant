// Test-process-only transport fixture. Production code has no SSRF allowlist or private-IP bypass.
const dns = require('node:dns/promises');
const http = require('node:http');
const https = require('node:https');
const originalLookup = dns.lookup;
const originalRequest = http.request;
const fixtureHost = hostname => hostname.endsWith('.reading.test');
dns.lookup = async function(hostname, options) {
  if (!fixtureHost(hostname)) return originalLookup.call(this, hostname, options);
  const answers = hostname.startsWith('dns-private.') ? [{ address: '127.0.0.1', family: 4 }] : hostname.startsWith('dns-mixed.') ? [{ address: '93.184.216.34', family: 4 }, { address: '10.0.0.1', family: 4 }] : [{ address: '93.184.216.34', family: 4 }];
  return options?.all ? answers : answers[0];
};
function patch(original) {
  return function(url, options, callback) {
    const target = typeof url === 'string' || url instanceof URL ? new URL(url) : null;
    if (!target || !fixtureHost(target.hostname)) return original.apply(this, arguments);
    // Only the test Node process reroutes the already validated public destination to our local fixture.
    return originalRequest.call(http, { ...options, protocol: 'http:', hostname: '127.0.0.1', port: 7004, path: `/${target.hostname}${target.pathname}${target.search}`, lookup: undefined, family: 4, headers: { ...options.headers, host: target.hostname } }, callback);
  };
}
http.request = patch(http.request); https.request = patch(https.request);
require('node:module').syncBuiltinESMExports();
