import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { cinemaLogo, venueIcon } from '../src/cinemaLogos.js';

test('a cinema gets only its own logo', () => {
  assert.equal(cinemaLogo('PVR: Brookefields Mall, Coimbatore', 'coimbatore'), '/cinemas/pvr.webp');
  assert.equal(cinemaLogo('EROS INOX IMAX Cinema', 'mumbai'), '/cinemas/inox.webp');
  assert.equal(cinemaLogo('Miraj Cinemas: SRK Mall, Coimbatore', 'coimbatore'), '/cinemas/miraj-cinemas.webp');
  assert.equal(cinemaLogo('APA Cinemas 4K Dolby Atmos', 'coimbatore'), '/cinemas/apa-cinemas-64.webp');
  assert.equal(cinemaLogo('Murugan Cinemas PLF 4K, Ambattur', 'chennai'), '/cinemas/murugan-cinemas.webp');
  // A different Murugan Cinemas in another city, and names that only look similar.
  assert.equal(cinemaLogo('Murugan Cinemas A/C 4K Atmos: Thudiyalur', 'coimbatore'), null);
  assert.equal(cinemaLogo('Wave Cinemas Annexe', undefined), '/cinemas/wave-cinemas.webp');
  assert.equal(cinemaLogo('Goldspot Cinema', 'mumbai'), null);
  assert.equal(cinemaLogo('KG Cinemas: Coimbatore', 'coimbatore'), '/cinemas/kg-cinemas.webp');
  assert.equal(cinemaLogo('', 'chennai'), null);
  assert.equal(cinemaLogo('Karpagam Grandplex: Sundarapuram', 'coimbatore'), '/cinemas/karpagam-grandplex.webp');
  assert.equal(cinemaLogo('Karpagam Theatres 4K Dolby Atmos: Coimbatore', 'coimbatore'), '/cinemas/bms-karpagam1.webp');
  assert.equal(cinemaLogo('Broadway Cinemas: Tirupur', 'tiruppur'), '/cinemas/bms-broadway.webp');
  assert.equal(cinemaLogo('Balaji Theatre:Tavarekere(Next to Lakshmi Theatre)', 'bengaluru'), null);
});

test('only BookMyShow cinema icons are accepted as links', () => {
  const icon = 'https://assets-in.bmscdn.com/moviesmaster/movies-showtimes/v4/cinema-icon/karpagam_kprc.png';
  assert.equal(venueIcon(icon), icon);
  for (const bad of [undefined, 'https://evil.test/cinema-icon/a.png', 'javascript:alert(1)', icon + '?x=1', icon.replace('karpagam_kprc', 'default')]) assert.equal(venueIcon(bad), null);
});

test('every logo named in the list exists, and none is left over', () => {
  const source = readFileSync(new URL('../src/cinemaLogos.js', import.meta.url), 'utf8');
  const named = new Set([...source.matchAll(/": "([a-z0-9-]+)"/g)].map(([, file]) => file + '.webp'));
  for (const file of named) assert.ok(existsSync(new URL('../public/cinemas/' + file, import.meta.url)), file);
  assert.deepEqual(readdirSync(new URL('../public/cinemas/', import.meta.url)).filter((file) => !named.has(file)), []);
});
