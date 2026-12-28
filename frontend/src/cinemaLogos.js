// Cinema logos shown on District's public city pages, BookMyShow's cinema icons, and KG's own site. Each belongs to its cinema.
// Regenerate the files in public/cinemas if a chain changes its logo.
const CHAINS = {
  "pvr": "pvr",
  "inox": "inox",
  "cinepolis": "cinepolis",
  "miraj cinemas": "miraj-cinemas",
  "moviemax": "moviemax",
  "ags cinemas": "ags-cinemas",
  "rajhans cinemas": "rajhans-cinemas",
  "gold cinema": "gold-cinema",
  "svc": "svc",
  "newfangled miniplex": "newfangled-miniplex",
  "mythri theatres": "mythri-theatres",
  "movietime": "movietime",
  "kasthoori cinemas": "kasthoori-cinemas",
  "city gold": "city-gold",
  "maxus cinemas": "maxus-cinemas",
  "devgn cinex": "devgn-cinex",
  "wave cinemas": "wave-cinemas",
  "m2k": "m2k",
  "1 cinemas": "mukta-a2",
  "us cinemas": "us-cinemas",
  "ssr": "ssr",
  "svf cinemas": "svf-cinemas",
  "wave": "wave-cinemas",
  "broadway cinemas": "bms-broadway",
  "cosmo cinemas": "bms-cosmo",
  "asian cinemart": "bms-asian",
  "asian m cube": "bms-asian",
  "gopalan": "bms-gopalan",
  "connplex": "bms-connplex",
  "amb cinemas": "bms-amb",
  "aaa cinemas": "bms-aaa",
  "prasads multiplex": "bms-prasads",
  "loop cinemas": "bms-loop",
  "rdb cinemas": "bms-rdb",
  "roongta cinemas": "bms-roongta",
  "sanelite cinemas": "bms-sanelite",
  "g3s cinemas": "bms-g3s",
  "qla cinemas": "bms-qla",
  "sree kaleeswary": "bms-sreekaleeswary",
  "spr cinecastle": "bms-spr",
  "tivoli cinemas": "bms-tivoli",
  "mayajaal": "bms-mayajaal"
};
// A single theatre's name is only trusted in its own city.
const THEATRES = {
  "ahmedabad": {
    "apple cinema": "apple-cinema",
    "apple multiplex": "apple-cinema",
    "devi multiplex": "devi-multiplex",
    "mango plus cinemas": "mango-plus-cinemas",
    "r world r21": "r-world-r21",
    "revolution multiplex": "revolution-multiplex",
    "rupam multiplex": "rupam-multiplex",
    "wide angle multiplex": "wide-angle-multiplex"
  },
  "bengaluru": {
    "swagath": "bms-swagath",
    "balaji cinema": "balaji-cinema",
    "mukunda": "mukunda",
    "innovative multiplex marathahalli": "innovative-multiplex-marathahalli",
    "maruthi cinemas": "maruthi-cinemas",
    "sri lakshmi cinemas": "sri-lakshmi-cinemas",
    "sri vinayaka cinemas": "sri-vinayaka-cinemas",
    "vinayaka cineluxe": "vinayaka-cineluxe"
  },
  "chennai": {
    "rohini silver screens": "bms-rohini",
    "vels theatres": "bms-vels",
    "bharath theatre": "bharath-theatre",
    "casino cinemas": "casino-cinemas",
    "ega cinemas": "ega-cinemas",
    "ganesh cinemas christie": "ganesh-cinemas-christie",
    "idream cinemas": "idream-cinemas",
    "kamala cinemas": "kamala-cinemas",
    "kasi": "kasi",
    "meenakshi cinemas manali": "meenakshi-cinemas-manali",
    "mk cinemas multiplex": "mk-cinemas-multiplex",
    "murugan cinemas": "murugan-cinemas",
    "mvr cinemas and": "mvr-cinemas-and",
    "rakki ambattur": "rakki-ambattur",
    "sangam cinemas": "sangam-cinemas",
    "santhalinga cinemas multiplex": "santhalinga-cinemas-multiplex",
    "seven screen s": "seven-screen-s",
    "sri ganga cinemas": "sri-ganga-cinemas",
    "sri pandian surround": "sri-pandian-surround",
    "sri shanmuga": "sri-shanmuga",
    "sri venkateswara theatre": "sri-venkateswara-theatre",
    "varadaraja cinemas": "varadaraja-cinemas",
    "velco cinemas": "velco-cinemas",
    "vettri theatres": "vettri-theatres",
    "vidya theatre": "vidya-theatre"
  },
  "coimbatore": {
    "apa cinemas": "apa-cinemas-64",
    "city cinema": "city-cinema",
    "kg cinemas": "kg-cinemas",
    "karpagam grandplex": "karpagam-grandplex",
    "karpagam theatres": "bms-karpagam1"
  },
  "hyderabad": {
    "anjali movie max": "anjali-movie-max",
    "cine town indra": "cine-town-indra",
    "kumar": "kumar",
    "rajdhani deluxe": "rajdhani-deluxe",
    "roongta cinemas": "roongta-cinemas",
    "sangeetha theatre": "sangeetha-theatre",
    "sree ramana gold": "sree-ramana-gold",
    "sree ramana theatre": "sree-ramana-theatre",
    "sri venkateswara": "sri-venkateswara",
    "uk cineplex": "mukta-a2"
  },
  "kochi": {
    "magic frames cinemas": "magic-frames-cinemas",
    "pan cinemas": "pan-cinemas"
  },
  "kolkata": {
    "chhotu maharaj": "chhotu-maharaj",
    "nazrultirtha cinema": "nazrultirtha-cinema",
    "rathindra multiplex": "rathindra-multiplex",
    "udayan cinema": "udayan-cinema"
  },
  "mumbai": {
    "bharat cineplex": "bharat-cineplex"
  },
  "new-delhi": {
    "akr cinemas": "akr-cinemas",
    "apsara cinema": "apsara-cinema",
    "b18 cinemas": "b18-cinemas",
    "g3s cinema": "g3s-cinema",
    "galaxie multiplex": "galaxie-multiplex",
    "meenakshi multiplex cinema": "meenakshi-multiplex-cinema",
    "movie magic cinema": "movie-magic-cinema",
    "msx silver city": "msx-silver-city",
    "new us cinemas": "new-us-cinemas",
    "pristine mall sec": "pristine-mall-sec",
    "qla cinemas": "qla-cinemas",
    "roongta cinema shopprix": "roongta-cinema-shopprix",
    "rr cinema jaipuria": "rr-cinema-jaipuria",
    "rr cinema omaxe": "rr-cinema-jaipuria",
    "silvercity multiplex": "silvercity-multiplex",
    "skylit cinemas": "skylit-cinemas",
    "us cinema": "new-us-cinemas",
    "us cinemas eros": "new-us-cinemas"
  },
  "pune": {
    "city pride multiplex": "city-pride-multiplex"
  },
  "trichy": {
    "lakshmi talkies": "lakshmi-talkies"
  }
};
const SPECS = new Set(['4k', '2k', 'a', 'c', 'ac', 'rgb', 'laser', 'dolby', 'atmos', '70mm', '3d', 'dts', 'x', '7', '1', 'plf']);
const words = (value) => String(value || '').toLowerCase().match(/[a-z0-9]+/g) ?? [];
const begins = (name, key) => (name + ' ').startsWith(key + ' ');

/** The logo file for a cinema, or null when we have none that is certainly its own. */
export function cinemaLogo(name, city) {
  const full = words(name).join(' ');
  for (const chain of ['pvr', 'inox', 'cinepolis', 'movietime']) {
    if ((' ' + full + ' ').includes(' ' + chain + ' ')) return '/cinemas/' + CHAINS[chain] + '.webp';
  }
  const plain = words(name).filter((word) => !SPECS.has(word)).join(' ');
  const local = THEATRES[city] ?? {};
  const own = Object.keys(local).filter((key) => begins(plain, key)).sort((a, b) => b.length - a.length)[0];
  if (own) return '/cinemas/' + local[own] + '.webp';
  const chain = Object.keys(CHAINS).find((key) => begins(full, key));
  return chain ? '/cinemas/' + CHAINS[chain] + '.webp' : null;
}

/** BookMyShow's own icon link, accepted only from its icon folder. Its blank default icon is skipped. */
export const venueIcon = (url) =>
  (/^https:\/\/assets-in\.bmscdn\.com\/[\w/.-]*\/cinema-icon\/(?!default)[\w-]+\.(png|webp|jpg)$/i.test(url || '') ? url : null);
