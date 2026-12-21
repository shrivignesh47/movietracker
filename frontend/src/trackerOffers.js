export function availablePackages(settings = {}) {
  return settings.tracker_packages ?? [
    { id: 'standard', name: '3-movie package', movies: settings.plan_trackers ?? 3,
      price_paise: settings.plan_price_paise ?? 9900, days: settings.plan_days ?? 30, active: true },
    { id: 'duo', name: '2-movie package', movies: 2, price_paise: 2200, days: 30, active: true },
  ];
}

export const formatPlanPrice = (paise) => '₹' + (paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 });
export const refundPolicyPath = '/cancellation-refunds';
export const refundPolicySummary = 'A missed paid alert may qualify for a refund if matching bookings opened.';

export const featuredMovies = [{
  id: 'doomsday', title: 'Avengers: Doomsday', active: true,
  release_at: '2026-12-17T00:00:00+05:30',
  poster_url: 'https://assets-in.bmscdn.com/discovery-catalog/events/tr:w-400,h-600,bg-CCCCCC,e-usm-2-2-0.5-0.008/et00439706-zlqtzyrupz-portrait.jpg',
}];
