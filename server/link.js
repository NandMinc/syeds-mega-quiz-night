// Gets a file from a link someone gave. This server sits on a home network, so it only ever talks to public addresses: every
// address a name stands for is checked at the moment of connecting, and so is every redirect.
import { lookup } from 'node:dns';
import { get } from 'node:https';
import { BlockList, isIP } from 'node:net';
import { problem } from './problem.js';

const inside = new BlockList();
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3]]) inside.addSubnet(net, bits, 'ipv4');
/** Only ordinary public addresses. For IPv6 that's 2000::/3 without the ranges that carry an IPv4 address in them. */
export function isPublic(address) {
  if (isIP(address) === 4) return !inside.check(address, 'ipv4');
  return isIP(address) === 6 && /^[23][0-9a-f]{3}:/i.test(address) && !/^(2002|2001:0{0,4}:|2001:db8|2001::)/i.test(address);
}
const WAIT = 20_000;
const refuse = () => problem('That link can’t be used here.');

function publicLookup(host, options, done) {
  lookup(host, { ...options, all: true }, (error, found) => {
    if (error) return done(error);
    if (!found.length || !found.every((x) => isPublic(x.address))) return done(refuse());
    return options.all ? done(null, found) : done(null, found[0].address, found[0].family);
  });
}

/** Resolves to the response, a stream with headers. `mayGo(host)` limits where it and its redirects lead. */
export async function fetchPublic(link, mayGo = () => true) {
  let url = link;
  for (let hops = 0; hops < 6; hops++) {
    let to;
    try { to = new URL(url, hops ? link : undefined); } catch { throw problem('That isn’t a link.'); }
    const name = to.hostname.replace(/^\[|\]$/g, '');
    if (to.protocol !== 'https:' || (to.port && to.port !== '443') || to.username || (isIP(name) && !isPublic(name)) || !mayGo(to.hostname)) throw to.protocol === 'http:' ? problem('Only links that start with https:// work.') : refuse();
    const response = await new Promise((done, fail) => {
      const request = get(to, { lookup: publicLookup, headers: { 'User-Agent': 'quiz-night', Accept: '*/*' }, timeout: WAIT }, done);
      request.on('timeout', () => request.destroy(problem('That link took too long.')));
      request.on('error', (error) => fail(error.expected ? error : problem('Nothing came back from that link.')));
    });
    if (response.statusCode === 200) return response;
    response.destroy();
    if (![301, 302, 303, 307, 308].includes(response.statusCode) || !response.headers.location) throw problem('That link doesn’t lead to a file anyone can open.');
    url = new URL(response.headers.location, to).href;
  }
  throw problem('That link goes in circles.');
}
