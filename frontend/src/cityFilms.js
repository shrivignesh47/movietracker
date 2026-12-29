const LANGUAGES = {
  Tamil: 'chennai coimbatore madurai trichy tiruchirappalli salem erode tirupur tiruppur vellore puducherry pondicherry tirunelveli thanjavur dindigul pollachi karur namakkal hosur kanchipuram cuddalore nagercoil thoothukudi sivakasi theni kumbakonam ooty',
  Telugu: 'hyderabad secunderabad vijayawada visakhapatnam vizag warangal tirupati nizamabad karimnagar guntur khammam nellore rajahmundry kurnool kakinada anantapur eluru ongole kadapa',
  Malayalam: 'kochi thrissur thiruvananthapuram trivandrum kozhikode kannur kollam palakkad kottayam alappuzha malappuram',
  Kannada: 'bengaluru bangalore mysuru mysore mangaluru mangalore hubballi hubli belagavi davangere shivamogga tumakuru udupi',
  Marathi: 'mumbai pune nagpur nashik thane kolhapur aurangabad solapur navi-mumbai',
  Gujarati: 'ahmedabad surat vadodara rajkot gandhinagar bhavnagar jamnagar',
  Bengali: 'kolkata howrah siliguri durgapur asansol',
};
const byCity = new Map(Object.entries(LANGUAGES).flatMap(([language, cities]) => cities.split(' ').map((city) => [city, language])));

/** The language most local films are in; for a city we don't know, the one most films now showing there are in. */
export function cityLanguage(city, movies = []) {
  if (byCity.has(city)) return byCity.get(city);
  const counts = new Map();
  for (const { language, release_status: status } of movies) {
    if (language && status !== 'upcoming' && language !== 'English') counts.set(language, (counts.get(language) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'Hindi';
}

/** Upcoming films for this city: local language first, then Hindi and English. Never another region's. */
export function cityFilms(city, movies, count = 5) {
  const local = cityLanguage(city, movies);
  const rank = ({ language }) => {
    const spoken = String(language || '').split(/[,|/]+/).map((item) => item.trim());
    return spoken.includes(local) ? 0 : spoken.includes('Hindi') || spoken.includes('English') ? 1 : 2;
  };
  const fit = movies.filter((movie) => movie.poster_url && rank(movie) < 2);
  const upcoming = fit.filter((movie) => movie.release_status === 'upcoming');
  return (upcoming.length ? upcoming : fit).map((movie, index) => [rank(movie), index, movie])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, count).map(([, , movie]) => movie);
}
