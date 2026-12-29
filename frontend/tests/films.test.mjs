import assert from 'node:assert/strict';
import test from 'node:test';
import { cityFilms, cityLanguage } from '../src/cityFilms.js';

const film = (title, language, release_status = 'upcoming') => ({ title, language, release_status, poster_url: 'p' });
const list = [film('Jumanji', 'English'), film('Sangeetha Bar', 'Kannada'), film('Reunion', 'Tamil'), film('Mysaa', 'Telugu'),
  film('Rubam', 'Tamil'), film('Now', 'Tamil', 'now_showing')];

test('the top section shows films for the chosen city', () => {
  assert.deepEqual(cityFilms('coimbatore', list).map(({ title }) => title), ['Reunion', 'Rubam', 'Jumanji']);
  assert.deepEqual(cityFilms('bengaluru', list).map(({ title }) => title), ['Sangeetha Bar', 'Jumanji']);
  assert.deepEqual(cityFilms('hyderabad', list).map(({ title }) => title), ['Mysaa', 'Jumanji']);
  assert.deepEqual(cityFilms('coimbatore', [list[5]]).map(({ title }) => title), ['Now']);
  assert.deepEqual(cityFilms('coimbatore', []), []);
  assert.equal(cityLanguage('somewhere', list), 'Tamil');
  assert.equal(cityLanguage('somewhere'), 'Hindi');
});
