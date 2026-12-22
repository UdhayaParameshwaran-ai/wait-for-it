/**
 * Public drand relays, tried in order. Any one is enough: beacons are checked by signature.
 * The security policy lets pages talk to exactly these.
 */
export const DRAND_RELAYS = [
  "https://api.drand.sh",
  "https://drand.cloudflare.com",
  "https://api2.drand.sh",
  "https://api3.drand.sh",
];
