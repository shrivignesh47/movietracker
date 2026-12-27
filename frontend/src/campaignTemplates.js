const browse = 'https://movietracker.webuildin.tech/#tracker';
const alerts = 'https://movietracker.webuildin.tech/alerts';
const plans = 'https://movietracker.webuildin.tech/subscription';

// Booking and offer announcements should only be used after checking the details.
export const campaignTemplates = [
  ['open', 'Bookings open', '{movie} tickets are open in {city}',
    'Bookings for {movie} are open in {city}. Check the latest showtimes and book through your preferred ticketing platform.\n\n{link}'],
  ['hurry', 'Hurry, pick a show', 'Hurry! Find your show for {movie}',
    'Planning to watch {movie} in {city}? Check seats early for the best chance of getting your preferred time and seats together.\n\n{link}'],
  ['recommend', 'Movie recommendation', 'Watch {movie} in {city}',
    'Looking for your next cinema outing? Take a look at {movie} and see what’s playing near you.\n\n{link}'],
  ['weekend', 'Weekend movie pick', 'Make it a {movie} weekend',
    'Planning a weekend movie in {city}? Compare showtimes for {movie} and pick a time that works for everyone.\n\n{link}'],
  ['release', 'Release day', '{movie} is out today',
    'Release day is here! Explore today’s {movie} showtimes in {city} and choose your cinema.\n\n{link}'],
  ['new-shows', 'Extra shows added', 'New {movie} showtimes in {city}',
    'More showtimes for {movie} have been added in {city}. Take another look if your preferred time wasn’t available earlier.\n\n{link}'],
  ['alert', 'Upcoming movie alert', 'Waiting for {movie} tickets?',
    'Set a booking alert for {movie} in {city}. Choose a theatre and get notified when matching bookings open.\n\n' + browse],
  ['offer', 'Offer code', '{offer} on MovieTracker',
    'Use code {code} for {offer} on eligible MovieTracker purchases. Valid until {deadline}. Offer terms appear at checkout.\n\n' + plans],
  ['movie-offer', 'Movie alert offer', 'Get {offer} on a {movie} booking alert',
    'Set a MovieTracker booking alert for {movie} and use {code} at checkout for {offer}. Offer ends {deadline}.\n\n' + browse],
  ['first-alert', 'First tracker reminder', 'Set your first MovieTracker alert',
    'Pick a movie, choose your city and theatre, and we’ll watch for bookings to open. Your first tracker only takes a minute to set up.\n\n' + browse],
  ['checkout', 'Checkout reminder', 'Still interested in your MovieTracker alert?',
    'If you’d still like a booking alert, sign in to MovieTracker and check your alerts. You can review the details before completing checkout.\n\n' + alerts],
  ['combo', 'Tracker package promotion', 'Tracking more than one movie?',
    'Got several releases on your list? Browse MovieTracker packages to see current prices, tracker limits and access periods.\n\n' + plans],
  ['seats', 'Seat map feature', 'See the seats before you book {movie}',
    'Open a {movie} showtime in {city} to check seat availability and compare seats where a live map is available.\n\n{link}'],
];

export const accountNoticeTemplates = [
  ['account-welcome', 'Welcome to MovieTracker', 'Welcome to MovieTracker',
    'Your MovieTracker account is ready. Sign in to manage your booking alerts, connected Telegram account, and email preferences.\n\n' + browse],
  ['service-update', 'Service update', 'MovieTracker service update',
    'We’re writing to let you know about an update to MovieTracker.\n\n{update}\n\n' + browse],
  ['maintenance', 'Scheduled maintenance', 'Scheduled MovieTracker maintenance',
    'MovieTracker maintenance is scheduled for {maintenanceWindow}. Some features may be temporarily unavailable during this window.\n\n{update}'],
  ['service-restored', 'Service restored', 'MovieTracker service restored',
    'The affected MovieTracker service is available again.\n\n{update}\n\nYou can review your alerts here: ' + alerts],
  ['account-settings', 'Account settings reminder', 'Review your MovieTracker alert settings',
    'Sign in to review your active alerts and check where notifications are sent. You can make changes from My Alerts.\n\n' + alerts],
];

export const campaignFields = {
  link: ['Movie or showtimes link (optional)', 'https://…'],
  offer: ['Offer', 'e.g. 25% off'],
  code: ['Offer code', 'e.g. MOVIE25'],
  deadline: ['Offer end date and time', 'e.g. 31 December, 11:59 PM IST'],
  update: ['Details to share', 'Describe the change and who it affects'],
  maintenanceWindow: ['Maintenance window (include time zone)', 'e.g. 7 January, 1–2 AM IST'],
};

const genericCopy = {
  open: ['New movie tickets are open', 'Check the latest showtimes and book through your preferred ticketing platform.'],
  hurry: ['Hurry! Find your next show', 'Check seats early for the best chance of getting your preferred time and seats together.'],
  recommend: ['Find your next movie', 'Looking for a cinema outing? See what’s playing near you.'],
  weekend: ['Find a movie for this weekend', 'Compare weekend showtimes and pick a time that works for everyone.'],
  release: ['Explore new releases', 'Find a new movie playing today and choose your cinema.'],
  'new-shows': ['Check the latest showtimes', 'Take another look if your preferred movie or showtime wasn’t available earlier.'],
  alert: ['Waiting for movie tickets?', 'Choose a movie and theatre and get notified when matching bookings open.'],
  'movie-offer': ['Get {offer} on a booking alert', 'Use {code} at checkout for {offer} on an eligible booking alert. Offer ends {deadline}.'],
  seats: ['See the seats before you book', 'Open a showtime to compare seats where a live seat map is available.'],
};

export function fillCampaignTemplate(template, { movie, city, cityCode, slug, ...details }) {
  const [, , title, body] = template;
  const link = details.link?.trim() || (movie && cityCode && slug
    ? `https://movietracker.webuildin.tech/movies/${encodeURIComponent(cityCode)}/${encodeURIComponent(slug)}` : browse);
  const fallback = !movie && genericCopy[template[0]];
  const values = { ...details, movie, city, link };
  const fill = (value) => (city ? value : value.replace(/ in \{city\}/g, ''))
    .replace(/\{(\w+)\}/g, (_, field) => values[field]?.trim() ?? '');
  return {
    subject: fill(fallback?.[0] || title).replace(/[\r\n]+/g, ' '),
    message: fill(fallback ? fallback[1] + '\n\n{link}' : body),
  };
}
