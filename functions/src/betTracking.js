/**
 * NHL Savant - Bet Tracking Functions
 * Updates bet results with game outcomes
 * Also grades Sharp Flow locked picks (NHL, CBB, MLB, NBA)
 */

const {onSchedule} = require("firebase-functions/v2/scheduler");
const {onRequest} = require("firebase-functions/v2/https");
const logger = require("firebase-functions/logger");
const admin = require("firebase-admin");
const { settledMoneyline, mainSlug, gameFromSettlement } = require("./polymarketSettle");

const ABBREV_MAP = {
  bos: "BOS", tor: "TOR", mtl: "MTL", ott: "OTT", buf: "BUF", det: "DET",
  tbl: "TBL", fla: "FLA", car: "CAR", wsh: "WSH", pit: "PIT", phi: "PHI",
  njd: "NJD", cbj: "CBJ", nsh: "NSH", wpg: "WPG", chi: "CHI", min: "MIN",
  dal: "DAL", stl: "STL", col: "COL", uta: "UTA", vgk: "VGK", lak: "LAK",
  ana: "ANA", sjs: "SJS", cgy: "CGY", edm: "EDM", van: "VAN", sea: "SEA",
  nyr: "NYR", nyi: "NYI",
};

// ESPN abbreviation → our 3-letter MLB code
const ESPN_MLB_TO_CODE = {
  ARI: "ari", ATL: "atl", BAL: "bal", BOS: "bos", CHC: "chc", CWS: "cws",
  CIN: "cin", CLE: "cle", COL: "col", DET: "det", HOU: "hou", KC: "kcr",
  LAA: "laa", LAD: "lad", MIA: "mia", MIL: "mil", MIN: "min", NYM: "nym",
  NYY: "nyy", OAK: "oak", PHI: "phi", PIT: "pit", SD: "sdp", SF: "sfg",
  SEA: "sea", STL: "stl", TB: "tbr", TEX: "tex", TOR: "tor", WSH: "wsh",
};

// ESPN abbreviation → our 3-letter NBA code
const ESPN_NBA_TO_CODE = {
  ATL: "atl", BOS: "bos", BKN: "bkn", CHA: "cha", CHI: "chi", CLE: "cle",
  DAL: "dal", DEN: "den", DET: "det", GS: "gsw", HOU: "hou", IND: "ind",
  LAC: "lac", LAL: "lal", MEM: "mem", MIA: "mia", MIL: "mil", MIN: "min",
  NO: "nop", NY: "nyk", NYK: "nyk", OKC: "okc", ORL: "orl", PHI: "phi",
  PHX: "phx", POR: "por", SAC: "sac", SA: "sas", SAS: "sas", TOR: "tor",
  UTAH: "uth", UTA: "uth", WAS: "was", WSH: "was",
  GSW: "gsw", NOP: "nop",
};

const NCAA_API_URL = "https://ncaa-api.henrygd.me/scoreboard/basketball-men/d1";
const ESPN_MLB_URL = "https://site.api.espn.com/apis/site/v2/sports/baseball/mlb/scoreboard";
const ESPN_NBA_URL = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard";
const ESPN_WNBA_URL = "https://site.api.espn.com/apis/site/v2/sports/basketball/wnba/scoreboard";
const ESPN_NFL_URL = "https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard";
const ESPN_CFB_URL = "https://site.api.espn.com/apis/site/v2/sports/football/college-football/scoreboard";
const ESPN_SOC_URLS = [
  "https://site.api.espn.com/apis/site/v2/sports/soccer/eng.1/scoreboard",
  "https://site.api.espn.com/apis/site/v2/sports/soccer/esp.1/scoreboard",
  "https://site.api.espn.com/apis/site/v2/sports/soccer/uefa.champions/scoreboard",
  "https://site.api.espn.com/apis/site/v2/sports/soccer/uefa.nations/scoreboard",
  "https://site.api.espn.com/apis/site/v2/sports/soccer/concacaf.nations.league/scoreboard",
];
const ESPN_UFC_URL = "https://site.api.espn.com/apis/site/v2/sports/mma/ufc/scoreboard";
const ESPN_ATP_URL = "https://site.api.espn.com/apis/site/v2/sports/tennis/atp/scoreboard";
const ESPN_HEADERS = {
  "User-Agent": "curl/8.7.1",
  "Accept": "application/json",
};

// ESPN WNBA abbreviation → our lowercased codes (mirrors gradeSharpActions.js).
const ESPN_WNBA_TO_CODE = {
  ATL: "atl", CHI: "chi", CON: "con", DAL: "dal", GS: "gsv", GSV: "gsv",
  IND: "ind", LV: "lva", LVA: "lva", LA: "las", LAS: "las", MIN: "min",
  NY: "nyl", NYL: "nyl", PHX: "pho", PHO: "pho", POR: "por", SEA: "sea",
  TOR: "tor", WAS: "was", WSH: "was",
};

// ESPN NFL abbreviation → our lowercased codes (mirrors gradeSharpActions.js).
const ESPN_NFL_TO_CODE = {
  ARI: "ari", ATL: "atl", BAL: "bal", BUF: "buf", CAR: "car", CHI: "chi",
  CIN: "cin", CLE: "cle", DAL: "dal", DEN: "den", DET: "det", GB: "gb",
  HOU: "hou", IND: "ind", JAC: "jax", JAX: "jax", KC: "kc", LV: "lv",
  LAC: "lac", LAR: "lar", MIA: "mia", MIN: "min", NE: "ne", NO: "no",
  NYG: "nyg", NYJ: "nyj", PHI: "phi", PIT: "pit", SEA: "sea", SF: "sf",
  TB: "tb", TEN: "ten", WAS: "was", WSH: "was",
};

const WNBA_NAME_TO_CODE = {
  atlantadream: "ATL", atlanta: "ATL", dream: "ATL",
  chicagosky: "CHI", chicago: "CHI", sky: "CHI",
  connecticutsun: "CON", connecticut: "CON", sun: "CON",
  dallaswings: "DAL", dallas: "DAL", wings: "DAL",
  goldenstatevalkyries: "GSV", goldenstate: "GSV", valkyries: "GSV", gsv: "GSV", gs: "GSV",
  indianafever: "IND", indiana: "IND", fever: "IND",
  losangelessparks: "LAS", lasparks: "LAS", losangeles: "LAS", sparks: "LAS", las: "LAS", la: "LAS",
  lasvegasaces: "LVA", lasvegas: "LVA", aces: "LVA", lva: "LVA", lv: "LVA",
  minnesotalynx: "MIN", minnesota: "MIN", lynx: "MIN",
  newyorkliberty: "NYL", newyork: "NYL", liberty: "NYL", nyl: "NYL", ny: "NYL",
  phoenixmercury: "PHO", phoenix: "PHO", mercury: "PHO", pho: "PHO", phx: "PHO",
  portlandfire: "POR", portland: "POR", fire: "POR",
  seattlestorm: "SEA", seattle: "SEA", storm: "SEA",
  torontotempo: "TOR", toronto: "TOR", tempo: "TOR",
  washingtonmystics: "WAS", washington: "WAS", mystics: "WAS", was: "WAS", wsh: "WAS",
};

function normalizeWNBAName(s) {
  return (s || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "");
}

function resolveWNBATeam(raw) {
  if (!raw) return null;
  const cleaned = String(raw)
      .replace(/\s*\((?:w|women|wnba)\)\s*$/i, "")
      .replace(/^wnba\s*:\s*/i, "")
      .trim();
  // Hard reject non-basketball titles (por∈esports / min∈gaming false matches).
  if (/\b(esports?|dota|csgo|counter[\s-]?strike|valorant|lol|league\s+of\s+legends|gaming)\b/i.test(cleaned)) {
    return null;
  }
  const n = normalizeWNBAName(cleaned);
  if (!n) return null;
  if (WNBA_NAME_TO_CODE[n]) return WNBA_NAME_TO_CODE[n];
  // Prefix or long-alias contains only — never short substring includes.
  let best = null;
  let bestLen = 0;
  for (const [alias, code] of Object.entries(WNBA_NAME_TO_CODE)) {
    if (alias.length < 3) continue;
    const prefixHit = n === alias || n.startsWith(alias);
    const longContains = alias.length >= 6 && n.includes(alias);
    if ((prefixHit || longContains) && alias.length > bestLen) {
      best = code;
      bestLen = alias.length;
    }
  }
  if (best) return best;
  const words = cleaned
      .replace(/([a-z])([A-Z])/g, "$1 $2")
      .split(/[\s/_.,\-]+/)
      .filter(Boolean);
  for (const w of words) {
    const wn = normalizeWNBAName(w);
    if (wn.length >= 3 && WNBA_NAME_TO_CODE[wn]) return WNBA_NAME_TO_CODE[wn];
  }
  return null;
}

function wnbaTeamsMatch(rawA, rawB) {
  const a = resolveWNBATeam(rawA);
  const b = resolveWNBATeam(rawB);
  return !!(a && b && a === b);
}

// NFL helpers (mirrors scripts/lib/nflTeams.js — functions/ is CJS).
const NFL_NAME_TO_CODE = {
  ari: "ARI", arizonacardinals: "ARI", arizona: "ARI", cardinals: "ARI",
  atl: "ATL", atlantafalcons: "ATL", atlanta: "ATL", falcons: "ATL",
  bal: "BAL", baltimoreravens: "BAL", baltimore: "BAL", ravens: "BAL",
  buf: "BUF", buffalobills: "BUF", buffalo: "BUF", bills: "BUF",
  car: "CAR", carolinapanthers: "CAR", carolina: "CAR", panthers: "CAR",
  chi: "CHI", chicagobears: "CHI", chicago: "CHI", bears: "CHI",
  cin: "CIN", cincinnatibengals: "CIN", cincinnati: "CIN", bengals: "CIN",
  cle: "CLE", clevelandbrowns: "CLE", cleveland: "CLE", browns: "CLE",
  dal: "DAL", dallascowboys: "DAL", dallas: "DAL", cowboys: "DAL",
  den: "DEN", denverbroncos: "DEN", denver: "DEN", broncos: "DEN",
  det: "DET", detroitlions: "DET", detroit: "DET", lions: "DET",
  gb: "GB", greenbaypackers: "GB", greenbay: "GB", packers: "GB",
  hou: "HOU", houstontexans: "HOU", houston: "HOU", texans: "HOU",
  ind: "IND", indianapoliscolts: "IND", indianapolis: "IND", colts: "IND",
  jax: "JAX", jac: "JAX", jacksonvillejaguars: "JAX", jacksonville: "JAX", jaguars: "JAX",
  kc: "KC", kansascitychiefs: "KC", kansascity: "KC", chiefs: "KC",
  lv: "LV", lasvegasraiders: "LV", lasvegas: "LV", raiders: "LV", oaklandraiders: "LV",
  lac: "LAC", losangeleschargers: "LAC", lachargers: "LAC", chargers: "LAC",
  lar: "LAR", losangelesrams: "LAR", larams: "LAR", rams: "LAR",
  mia: "MIA", miamidolphins: "MIA", miami: "MIA", dolphins: "MIA",
  min: "MIN", minnesotavikings: "MIN", minnesota: "MIN", vikings: "MIN",
  ne: "NE", newenglandpatriots: "NE", newengland: "NE", patriots: "NE",
  no: "NO", neworleanssaints: "NO", neworleans: "NO", saints: "NO",
  nyg: "NYG", newyorkgiants: "NYG", nygiants: "NYG", giants: "NYG",
  nyj: "NYJ", newyorkjets: "NYJ", nyjets: "NYJ", jets: "NYJ",
  phi: "PHI", philadelphiaeagles: "PHI", philadelphia: "PHI", eagles: "PHI",
  pit: "PIT", pittsburghsteelers: "PIT", pittsburgh: "PIT", steelers: "PIT",
  sea: "SEA", seattleseahawks: "SEA", seattle: "SEA", seahawks: "SEA",
  sf: "SF", sanfrancisco49ers: "SF", sanfrancisco: "SF", "49ers": "SF", niners: "SF",
  tb: "TB", tampabaybuccaneers: "TB", tampabay: "TB", buccaneers: "TB", bucs: "TB",
  ten: "TEN", tennesseetitans: "TEN", tennessee: "TEN", titans: "TEN",
  was: "WAS", wsh: "WAS", washingtoncommanders: "WAS", washington: "WAS",
  commanders: "WAS", footballteam: "WAS", redskins: "WAS",
};

function normalizeNFLName(s) {
  return (s || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "");
}

function resolveNFLTeam(raw) {
  if (!raw) return null;
  const cleaned = String(raw)
      .replace(/\s*\((?:nfl|football|preseason)\)\s*$/i, "")
      .replace(/^nfl\s*:\s*/i, "")
      .trim();
  if (/\b(esports?|dota|csgo|valorant|lol|ncaa|college|wnba|nba|mlb|nhl|ufc|mma)\b/i.test(cleaned)
      && !/\bnfl\b/i.test(cleaned)) {
    if (!/cardinals|falcons|ravens|bills|panthers|bears|bengals|browns|cowboys|broncos|lions|packers|texans|colts|jaguars|chiefs|raiders|chargers|rams|dolphins|vikings|patriots|saints|giants|jets|eagles|steelers|seahawks|49ers|buccaneers|titans|commanders/i.test(cleaned)) {
      return null;
    }
  }
  const n = normalizeNFLName(cleaned);
  if (!n) return null;
  if (NFL_NAME_TO_CODE[n]) return NFL_NAME_TO_CODE[n];
  let best = null;
  let bestLen = 0;
  for (const [alias, code] of Object.entries(NFL_NAME_TO_CODE)) {
    if (alias.length < 3) continue;
    const prefixHit = n === alias || n.startsWith(alias);
    const longContains = alias.length >= 6 && n.includes(alias);
    if ((prefixHit || longContains) && alias.length > bestLen) {
      best = code;
      bestLen = alias.length;
    }
  }
  if (best) return best;
  const words = cleaned
      .replace(/([a-z])([A-Z])/g, "$1 $2")
      .split(/[\s/_.,\-]+/)
      .filter(Boolean);
  for (const w of words) {
    const wn = normalizeNFLName(w);
    if (wn.length >= 3 && NFL_NAME_TO_CODE[wn]) return NFL_NAME_TO_CODE[wn];
  }
  return null;
}

function nflTeamsMatch(rawA, rawB) {
  const a = resolveNFLTeam(rawA);
  const b = resolveNFLTeam(rawB);
  return !!(a && b && a === b);
}

const CFB_NAME_TO_CODE = require("./cfbNameToCode.json");

function normalizeCFBName(s) {
  return (s || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "");
}

function resolveCFBTeam(raw) {
  if (!raw) return null;
  const cleaned = String(raw)
      .replace(/\s*\((?:cfb|ncaaf|ncaa\s*football|college\s*football|fbs|fcs)\)\s*$/i, "")
      .replace(/^(?:cfb|ncaaf|ncaa)\s*:\s*/i, "")
      .replace(/\s+runnin['’]?\s*$/i, "")
      .trim();
  const n = normalizeCFBName(cleaned);
  if (!n) return null;
  if (CFB_NAME_TO_CODE[n]) return CFB_NAME_TO_CODE[n];
  const OTHER_SCHOOL = /^(state|st|central|southern|northern|eastern|western|christian|tech|am|aandm|ia|ohio|martin|monroe|lynchburg|permian|international|baptist|college|famu|poly|mines|commerce)/;
  let best = null;
  let bestLen = 0;
  for (const [alias, code] of Object.entries(CFB_NAME_TO_CODE)) {
    if (alias.length <= 4) continue;
    if (!n.startsWith(alias)) continue;
    const rest = n.slice(alias.length);
    if (rest && OTHER_SCHOOL.test(rest)) continue;
    if (alias.length > bestLen) {
      best = code;
      bestLen = alias.length;
    }
  }
  return best;
}

function cfbTeamsMatch(rawA, rawB) {
  const a = resolveCFBTeam(rawA);
  const b = resolveCFBTeam(rawB);
  return !!(a && b && a === b);
}

// UFC fighter helpers (mirrors scripts/lib/ufcFighters.js — functions/ is CJS).
const UFC_ALIASES = {
  benoitsaintdenis: "benoitsaintdenis",
  terrancemckinney: "terrancemckinney",
  bobbygreen: "kinggreen",
  kinggreen: "kinggreen",
};

function normalizeFighterName(s) {
  return (s || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "");
}

function resolveUFCFighter(raw) {
  if (!raw) return null;
  const cleaned = String(raw)
      .replace(/\s*\([^)]*\)\s*$/g, "")
      .replace(/^ufc\s*\d+\s*:\s*/i, "")
      .trim();
  const n = normalizeFighterName(cleaned);
  if (!n || n.length < 3) return null;
  return UFC_ALIASES[n] || n;
}

function fightersMatch(rawA, rawB) {
  const a = resolveUFCFighter(rawA);
  const b = resolveUFCFighter(rawB);
  return !!(a && b && a === b);
}

function isGradableUFCMainML(pos) {
  if (!pos) return false;
  const mt = (pos.marketType || pos.market || "ml").toString().toLowerCase();
  if (mt && mt !== "ml" && mt !== "moneyline" && mt !== "h2h") return false;
  const blob = [
    pos.title, pos.marketTitle, pos.outcome, pos.teamName, pos.team, pos.sideLabel,
  ].filter(Boolean).join(" ");
  if (/win by|go the distance|method|ko\/?tko|submission|decision|rounds?\b|o\/u\s*\d|over\/under|parlay|champion|fight next/i.test(blob)) {
    return false;
  }
  return true;
}

function espnEventDateET(e) {
  if (!e?.date) return null;
  const d = new Date(e.date);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString("en-CA", {timeZone: "America/New_York"});
}

// World Cup country name → FIFA code (mirrors scripts/lib/soccerTeams.js —
// functions/ is CommonJS so it can't import that ESM module directly).
// Covers Polymarket, ESPN, and Odds API spelling variants.
const SOC_NAME_TO_CODE = {
  "algeria": "ALG", "argentina": "ARG", "australia": "AUS", "austria": "AUT",
  "belgium": "BEL", "bosniaherzegovina": "BIH", "bosniaandherzegovina": "BIH", "bosnia": "BIH",
  "brazil": "BRA", "canada": "CAN", "capeverde": "CPV", "caboverde": "CPV",
  "colombia": "COL",
  "cotedivoire": "CIV", "ivorycoast": "CIV",
  "drcongo": "COD", "congodr": "COD", "democraticrepublicofthecongo": "COD",
  "croatia": "CRO", "curacao": "CUW", "czechia": "CZE", "czechrepublic": "CZE",
  "ecuador": "ECU", "egypt": "EGY", "england": "ENG", "spain": "ESP",
  "france": "FRA", "germany": "GER", "ghana": "GHA", "haiti": "HAI",
  "iriran": "IRN", "iran": "IRN", "iraq": "IRQ", "italy": "ITA",
  "jordan": "JOR", "japan": "JPN",
  "korearepublic": "KOR", "southkorea": "KOR", "republicofkorea": "KOR",
  "saudiarabia": "KSA", "morocco": "MAR", "mexico": "MEX",
  "netherlands": "NED", "holland": "NED", "norway": "NOR", "newzealand": "NZL",
  "panama": "PAN", "paraguay": "PAR", "peru": "PER", "portugal": "POR",
  "qatar": "QAT", "southafrica": "RSA", "scotland": "SCO", "senegal": "SEN",
  "switzerland": "SUI", "sweden": "SWE", "tunisia": "TUN",
  "turkiye": "TUR", "turkey": "TUR",
  "uruguay": "URU", "usa": "USA", "unitedstates": "USA", "unitedstatesofamerica": "USA",
  "uzbekistan": "UZB",
  // UEFA Nations League + CONCACAF Nations League. Same codes as
  // scripts/lib/soccerTeams.js. Slovenia is SVN, Romania is ROU,
  // North Macedonia is MKD.
  "albania": "ALB",
  "andorra": "AND",
  "armenia": "ARM",
  "aruba": "ARU",
  "antiguaandbarbuda": "ATG",
  "azerbaijan": "AZE",
  "bermuda": "BER",
  "belarus": "BLR",
  "belize": "BLZ",
  "bonaire": "BON",
  "barbados": "BRB",
  "bulgaria": "BUL",
  "caymanislands": "CAY",
  "cuba": "CUB",
  "cyprus": "CYP",
  "denmark": "DEN",
  "dominica": "DMA",
  "estonia": "EST",
  "finland": "FIN",
  "faroeislands": "FRO",
  "georgia": "GEO",
  "gibraltar": "GIB",
  "guadeloupe": "GLP",
  "greece": "GRE",
  "grenada": "GRN",
  "guatemala": "GUA",
  "frenchguiana": "GUF",
  "guyana": "GUY",
  "hungary": "HUN",
  "republicofireland": "IRL", "ireland": "IRL",
  "iceland": "ISL",
  "israel": "ISR",
  "jamaica": "JAM",
  "kazakhstan": "KAZ",
  "kosovo": "KVX",
  "stlucia": "LCA", "saintlucia": "LCA",
  "liechtenstein": "LIE",
  "lithuania": "LTU",
  "luxembourg": "LUX",
  "latvia": "LVA",
  "saintmartin": "MAF", "stmartin": "MAF",
  "malta": "MLT",
  "moldova": "MDA",
  "northmacedonia": "MKD",
  "montenegro": "MNE",
  "montserrat": "MSR",
  "martinique": "MTQ",
  "nicaragua": "NCA",
  "northernireland": "NIR",
  "poland": "POL",
  "puertorico": "PUR",
  "romania": "ROU",
  "stkittsandnevis": "SKN", "saintkittsandnevis": "SKN",
  "elsalvador": "SLV",
  "sanmarino": "SMR",
  "serbia": "SRB",
  "slovakia": "SVK",
  "slovenia": "SVN",
  "sintmaarten": "SXM",
  "trinidadandtobago": "TRI",
  "ukraine": "UKR",
  "stvincentandthegrenadines": "VIN", "saintvincentandthegrenadines": "VIN",
  "wales": "WAL",
  // EPL
  "arsenal": "ARS", "arsenalfc": "ARS",
  "astonvilla": "AST", "astonvillafc": "AST",
  "bournemouth": "BOU", "afcbournemouth": "BOU",
  "brentford": "BRE", "brentfordfc": "BRE",
  "brightonandhovealbion": "BRI", "brightonhovealbion": "BRI", "brighton": "BRI",
  "chelsea": "CHE", "chelseafc": "CHE",
  "coventrycity": "COV", "coventry": "COV",
  "crystalpalace": "CRY",
  "everton": "EVE", "evertonfc": "EVE",
  "fulham": "FUL", "fulhamfc": "FUL",
  "hullcity": "HUL", "hull": "HUL",
  "ipswichtown": "IPS", "ipswich": "IPS",
  "leedsunited": "LEE", "leeds": "LEE",
  "liverpool": "LIV", "liverpoolfc": "LIV",
  "manchestercity": "MAC", "mancity": "MAC",
  "manchesterunited": "MUN", "manutd": "MUN", "manunited": "MUN",
  "newcastleunited": "NEW", "newcastle": "NEW",
  "nottinghamforest": "NOT", "nottingham": "NOT",
  "sunderland": "SUN",
  "tottenhamhotspur": "TOT", "tottenham": "TOT", "spurs": "TOT",
  // La Liga (EPY ≠ Spain ESP)
  "alaves": "ALA", "deportivoalaves": "ALA",
  "athleticbilbao": "BIL", "athleticclub": "BIL",
  "atleticomadrid": "MAD", "clubatleticodemadrid": "MAD", "atleti": "MAD",
  "barcelona": "BAR", "fcbarcelona": "BAR",
  "osasuna": "OSA", "caosasuna": "OSA",
  "celtavigo": "CEL", "celtadevigo": "CEL", "rcceltadevigo": "CEL", "celta": "CEL",
  "deportivolacoruna": "DEP", "deportivo": "DEP",
  "elche": "ELC", "elchecf": "ELC",
  "espanyol": "EPY", "rcdespanyol": "EPY", "rcdespanyoldebarcelona": "EPY",
  "getafe": "GET", "getafecf": "GET",
  "levante": "LEV", "levanteud": "LEV",
  "malaga": "MLG", "malagacf": "MLG",
  "rayovallecano": "RAY", "rayovallecanodemadrid": "RAY", "rayo": "RAY",
  "realbetis": "BET", "realbetisbalompie": "BET", "betis": "BET",
  "realmadrid": "REA", "realmadridcf": "REA",
  "realracingclubdesantander": "RRC", "realracingclub": "RRC", "racingsantander": "RRC",
  "realsociedad": "RSO", "realsociedaddefutbol": "RSO",
  "sevilla": "SEV", "sevillafc": "SEV",
  "valencia": "VAL", "valenciacf": "VAL",
  "villarreal": "VIL", "villarrealcf": "VIL",
  // UCL. porto ≠ portugal (POR).
  "aek": "AEK", "aekathens": "AEK",
  "bayernmunchen": "BAY", "fcbayernmunchen": "BAY", "bayernmunich": "BAY", "bayern": "BAY",
  "fkbodglimt": "BOD", "bodglimt": "BOD",
  "clubbruggekv": "BRU", "clubbrugge": "BRU",
  "bvborussia09dortmund": "BVB", "borussiadortmund": "BVB", "dortmund": "BVB",
  "como1907": "COM", "como": "COM",
  "porto": "FCP", "fcporto": "FCP",
  "fenerbahcesk": "FEN", "fenerbahce": "FEN",
  "feyenoordrotterdam": "FEY", "feyenoord": "FEY",
  "galatasaraysk": "GAL", "galatasaray": "GAL",
  "fcinternazionalemilano": "INT", "internazionalemilano": "INT", "internazionale": "INT", "intermilan": "INT", "inter": "INT",
  "lasklinz": "LAS", "lask": "LAS",
  "racingclubdelens": "LEN", "lens": "LEN",
  "lilleosc": "LIL", "lille": "LIL",
  "sscnapoli": "NAP", "napoli": "NAP",
  "parissaintgermainfc": "PSG", "parissaintgermain": "PSG", "psg": "PSG",
  "psveindhoven": "PSV", "psv": "PSV",
  "rbleipzig": "RBL",
  "asroma": "ROM", "roma": "ROM",
  "sabahfk": "SAB",
  "sportingcp": "SCP",
  "fkshakhtardonetsk": "SHK", "shakhtardonetsk": "SHK", "shakhtar": "SHK",
  "skslovanbratislava": "SLO", "slovanbratislava": "SLO",
  "skslaviapraha": "SLP", "slaviaprague": "SLP", "slaviapraha": "SLP",
  "vfbstuttgart": "STU", "stuttgart": "STU",
  "vikingfk": "VIK", "viking": "VIK",
};

function resolveSOCCode(raw) {
  const cleaned = String(raw || "")
      .replace(/^(?:the\s+)/i, "")
      .replace(/^(?:fc|cf|rcd|rc|ca|afc)\s+/i, "")
      .replace(/\s+(?:fc|cf|afc|cfc|sc)\s*$/i, "")
      .trim();
  const n = (cleaned)
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "");
  return SOC_NAME_TO_CODE[n] || SOC_NAME_TO_CODE[(raw || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "")] || null;
}

function impliedProbability(american) {
  if (!american || american === 0) return null;
  return american < 0
    ? Math.abs(american) / (Math.abs(american) + 100)
    : 100 / (american + 100);
}

/** Price actually locked. Peak / flagged is a different number and does not settle the bet. */
function finiteOdds(value) {
  const n = Number(value);
  return Number.isFinite(n) && n !== 0 ? n : null;
}

function lockedBetLine(sideData) {
  const lock = Number(sideData?.lock?.line);
  if (Number.isFinite(lock)) return lock;
  const peak = Number(sideData?.peak?.line);
  return Number.isFinite(peak) ? peak : 0;
}

function lockedBetOdds(sideData) {
  return finiteOdds(sideData?.lock?.odds)
    ?? finiteOdds(sideData?.peak?.odds)
    ?? finiteOdds(sideData?.lock?.pinnacleOdds)
    ?? finiteOdds(sideData?.peak?.pinnacleOdds)
    ?? 0;
}

function normalizeName(s) {
  return (s || "").toLowerCase()
      .replace(/\(.*?\)/g, "")
      .replace(/[^a-z0-9\s]/g, "")
      .replace(/\bsaint\b/g, "st")
      .replace(/\bstate\b/g, "st")
      .replace(/\bnc\b/g, "northcarolina")
      .replace(/\buconn\b/g, "connecticut")
      .replace(/\bole miss\b/g, "mississippi")
      .replace(/\bsmu\b/g, "southernmethodist")
      .replace(/\busc\b/g, "southerncalifornia")
      .replace(/\bucf\b/g, "centralflorida")
      .replace(/\btcu\b/g, "texaschristian")
      .replace(/\bbyu\b/g, "brighamyoung")
      .replace(/\blsu\b/g, "louisianast")
      .replace(/\bvcu\b/g, "virginiacommonwealth")
      .replace(/\s+/g, "")
      .trim();
}

function teamNamesMatch(a, b) {
  const na = normalizeName(a);
  const nb = normalizeName(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  const shorter = na.length <= nb.length ? na : nb;
  const longer = na.length <= nb.length ? nb : na;
  if (shorter.length >= 4 && longer.startsWith(shorter)) return true;
  if (shorter.length >= 5 && longer.includes(shorter)) {
    const ratio = shorter.length / longer.length;
    if (ratio >= 0.4) return true;
  }
  return false;
}

async function fetchNCAAFinalGames(dateStr) {
  try {
    const formatted = dateStr.replace(/-/g, "/");
    const res = await fetch(`${NCAA_API_URL}/${formatted}`);
    if (!res.ok) { logger.warn(`NCAA API ${res.status}`); return []; }
    const data = await res.json();
    return (data.games || [])
        .filter((g) => g.game?.gameState === "final")
        .map((g) => ({
          dateET: dateStr,
          awayTeam: g.game.away?.names?.short || "",
          homeTeam: g.game.home?.names?.short || "",
          awayScore: parseInt(g.game.away?.score) || 0,
          homeScore: parseInt(g.game.home?.score) || 0,
        }));
  } catch (e) {
    logger.error("NCAA fetch error:", e.message);
    return [];
  }
}

// ── Phantom-score guard ───────────────────────────────────────────────
// ESPN's `status.type` carries `state: "post"` for ANY past-the-clock
// game — including ones that never actually played (postponed by weather,
// canceled, suspended without a makeup). When the game didn't play,
// ESPN returns no scores, which `parseInt(undefined) || 0` quietly turns
// into 0-0. Down the pipe `calculateOutcome` then grades ML 0-0 as LOSS
// for the AWAY side and grades RUNLINE/PUCKLINE picks based on the
// phantom 0-0 — pure invented outcomes (e.g. ATL @ CWS 2026-06-11
// rained out, picks shipped as -3.0u of fake LOSSes).
//
// `STATUS_FINAL` is the only name that's safe to grade for MLB/NBA.
// We also accept the rare hockey/baseball completed-game variants
// (FINAL_OT, FINAL_PEN, FINAL_SO, FINAL_DELAYED) by allow-listing
// any name starting with "STATUS_FINAL".
//
// We DENY-list the four no-play states explicitly so a typo in a
// future ESPN status (e.g. STATUS_RAIN_DELAY) doesn't slip a no-play
// game through.
const isActuallyFinal = (statusType) => {
  if (!statusType) return false;
  const name = statusType.name || '';
  if (name.startsWith('STATUS_POSTPONED')) return false;
  if (name.startsWith('STATUS_CANCELED'))  return false;
  if (name.startsWith('STATUS_CANCELLED')) return false;
  if (name.startsWith('STATUS_SUSPENDED')) return false;
  if (name.startsWith('STATUS_RAIN_DELAY')) return false;
  if (name.startsWith('STATUS_DELAYED'))   return false;
  if (name.startsWith('STATUS_FORFEIT'))   return false;
  // Only after the deny-list — accept canonical finished states.
  return name.startsWith('STATUS_FINAL')
      || statusType.completed === true
      || statusType.state === 'post';
};

async function fetchMLBFinalGames() {
  try {
    const res = await fetch(ESPN_MLB_URL, {headers: ESPN_HEADERS});
    if (!res.ok) { logger.warn(`ESPN MLB API ${res.status}`); return []; }
    const data = await res.json();
    let postponedCount = 0;
    const games = (data.events || [])
        .filter((e) => {
          const st = e.competitions?.[0]?.status?.type;
          const ok = isActuallyFinal(st);
          if (!ok && (st?.state === 'post' || st?.completed)) {
            postponedCount++;
            const comp = e.competitions[0];
            const comps = comp.competitors || [];
            const away = comps.find((c) => c.homeAway === 'away') || {};
            const home = comps.find((c) => c.homeAway === 'home') || {};
            logger.warn(`[grader] SKIP MLB no-play game (${st?.name}): ${away.team?.displayName} @ ${home.team?.displayName}`);
          }
          return ok;
        })
        .map((e) => {
          const comp = e.competitions[0];
          const comps = comp.competitors || [];
          const away = comps.find((c) => c.homeAway === "away") || {};
          const home = comps.find((c) => c.homeAway === "home") || {};
          const awayAbbr = away.team?.abbreviation || "";
          const homeAbbr = home.team?.abbreviation || "";
          return {
            awayCode: ESPN_MLB_TO_CODE[awayAbbr] || awayAbbr.toLowerCase(),
            homeCode: ESPN_MLB_TO_CODE[homeAbbr] || homeAbbr.toLowerCase(),
            awayTeam: away.team?.displayName || awayAbbr,
            homeTeam: home.team?.displayName || homeAbbr,
            awayScore: parseInt(away.score) || 0,
            homeScore: parseInt(home.score) || 0,
          };
        });
    if (postponedCount > 0) {
      logger.info(`[grader] MLB: ${games.length} truly final, ${postponedCount} no-play skipped`);
    }
    return games;
  } catch (e) {
    logger.error("ESPN MLB fetch error:", e.message);
    return [];
  }
}

async function fetchNBAFinalGames() {
  try {
    const res = await fetch(ESPN_NBA_URL, {headers: ESPN_HEADERS});
    if (!res.ok) { logger.warn(`ESPN NBA API ${res.status}`); return []; }
    const data = await res.json();
    let postponedCount = 0;
    const games = (data.events || [])
        .filter((e) => {
          const st = e.competitions?.[0]?.status?.type;
          const ok = isActuallyFinal(st);
          if (!ok && (st?.state === 'post' || st?.completed)) {
            postponedCount++;
            const comp = e.competitions[0];
            const comps = comp.competitors || [];
            const away = comps.find((c) => c.homeAway === 'away') || {};
            const home = comps.find((c) => c.homeAway === 'home') || {};
            logger.warn(`[grader] SKIP NBA no-play game (${st?.name}): ${away.team?.displayName} @ ${home.team?.displayName}`);
          }
          return ok;
        })
        .map((e) => {
          const comp = e.competitions[0];
          const comps = comp.competitors || [];
          const away = comps.find((c) => c.homeAway === "away") || {};
          const home = comps.find((c) => c.homeAway === "home") || {};
          const awayAbbr = away.team?.abbreviation || "";
          const homeAbbr = home.team?.abbreviation || "";
          return {
            awayCode: ESPN_NBA_TO_CODE[awayAbbr] || awayAbbr.toLowerCase(),
            homeCode: ESPN_NBA_TO_CODE[homeAbbr] || homeAbbr.toLowerCase(),
            awayTeam: away.team?.displayName || awayAbbr,
            homeTeam: home.team?.displayName || homeAbbr,
            awayScore: parseInt(away.score) || 0,
            homeScore: parseInt(home.score) || 0,
          };
        });
    if (postponedCount > 0) {
      logger.info(`[grader] NBA: ${games.length} truly final, ${postponedCount} no-play skipped`);
    }
    return games;
  } catch (e) {
    logger.error("ESPN NBA fetch error:", e.message);
    return [];
  }
}

async function fetchWNBAFinalGames() {
  try {
    const res = await fetch(ESPN_WNBA_URL, {headers: ESPN_HEADERS});
    if (!res.ok) { logger.warn(`ESPN WNBA API ${res.status}`); return []; }
    const data = await res.json();
    let postponedCount = 0;
    const games = (data.events || [])
        .filter((e) => {
          const st = e.competitions?.[0]?.status?.type;
          const ok = isActuallyFinal(st);
          if (!ok && (st?.state === "post" || st?.completed)) {
            postponedCount++;
            const comp = e.competitions[0];
            const comps = comp.competitors || [];
            const away = comps.find((c) => c.homeAway === "away") || {};
            const home = comps.find((c) => c.homeAway === "home") || {};
            logger.warn(`[grader] SKIP WNBA no-play game (${st?.name}): ${away.team?.displayName} @ ${home.team?.displayName}`);
          }
          return ok;
        })
        .map((e) => {
          const comp = e.competitions[0];
          const comps = comp.competitors || [];
          const away = comps.find((c) => c.homeAway === "away") || {};
          const home = comps.find((c) => c.homeAway === "home") || {};
          const awayAbbr = away.team?.abbreviation || "";
          const homeAbbr = home.team?.abbreviation || "";
          const awayName = away.team?.displayName || awayAbbr;
          const homeName = home.team?.displayName || homeAbbr;
          return {
            dateET: espnEventDateET(e),
            awayCode: ESPN_WNBA_TO_CODE[awayAbbr]
              || (resolveWNBATeam(awayName) || "").toLowerCase()
              || awayAbbr.toLowerCase(),
            homeCode: ESPN_WNBA_TO_CODE[homeAbbr]
              || (resolveWNBATeam(homeName) || "").toLowerCase()
              || homeAbbr.toLowerCase(),
            awayTeam: awayName,
            homeTeam: homeName,
            awayScore: parseInt(away.score) || 0,
            homeScore: parseInt(home.score) || 0,
          };
        });
    if (postponedCount > 0) {
      logger.info(`[grader] WNBA: ${games.length} truly final, ${postponedCount} no-play skipped`);
    }
    return games;
  } catch (e) {
    logger.error("ESPN WNBA fetch error:", e.message);
    return [];
  }
}

async function fetchNFLFinalGames(dateStr) {
  try {
    const ymd = dateStr ? String(dateStr).replace(/-/g, "") : "";
    const urls = ymd
      ? [
        `${ESPN_NFL_URL}?dates=${ymd}`,
        `${ESPN_NFL_URL}?dates=${ymd}&seasontype=1`,
        `${ESPN_NFL_URL}?dates=${ymd}&seasontype=2`,
      ]
      : [ESPN_NFL_URL, `${ESPN_NFL_URL}?seasontype=1`];
    const seen = new Set();
    const games = [];
    let postponedCount = 0;
    for (const url of urls) {
      const res = await fetch(url, {headers: ESPN_HEADERS});
      if (!res.ok) { logger.warn(`ESPN NFL API ${res.status} ${url}`); continue; }
      const data = await res.json();
      for (const e of data.events || []) {
        const st = e.competitions?.[0]?.status?.type;
        const ok = isActuallyFinal(st);
        if (!ok && (st?.state === "post" || st?.completed)) {
          postponedCount++;
          const comp = e.competitions[0];
          const comps = comp.competitors || [];
          const away = comps.find((c) => c.homeAway === "away") || {};
          const home = comps.find((c) => c.homeAway === "home") || {};
          logger.warn(`[grader] SKIP NFL no-play game (${st?.name}): ${away.team?.displayName} @ ${home.team?.displayName}`);
          continue;
        }
        if (!ok) continue;
        const comp = e.competitions[0];
        const comps = comp.competitors || [];
        const away = comps.find((c) => c.homeAway === "away") || {};
        const home = comps.find((c) => c.homeAway === "home") || {};
        const awayAbbr = away.team?.abbreviation || "";
        const homeAbbr = home.team?.abbreviation || "";
        const awayName = away.team?.displayName || awayAbbr;
        const homeName = home.team?.displayName || homeAbbr;
        const g = {
          dateET: espnEventDateET(e),
          awayCode: ESPN_NFL_TO_CODE[awayAbbr]
            || (resolveNFLTeam(awayName) || "").toLowerCase()
            || awayAbbr.toLowerCase(),
          homeCode: ESPN_NFL_TO_CODE[homeAbbr]
            || (resolveNFLTeam(homeName) || "").toLowerCase()
            || homeAbbr.toLowerCase(),
          awayTeam: awayName,
          homeTeam: homeName,
          awayScore: parseInt(away.score) || 0,
          homeScore: parseInt(home.score) || 0,
        };
        const k = `${g.dateET || ""}|${g.awayCode}|${g.homeCode}`;
        if (seen.has(k)) continue;
        seen.add(k);
        games.push(g);
      }
      if (games.length) break;
    }
    if (postponedCount > 0) {
      logger.info(`[grader] NFL: ${games.length} truly final, ${postponedCount} no-play skipped`);
    }
    return games;
  } catch (e) {
    logger.error("ESPN NFL fetch error:", e.message);
    return [];
  }
}

async function fetchCFBFinalGames(dateStr) {
  try {
    const ymd = dateStr ? String(dateStr).replace(/-/g, "") : "";
    const urls = ymd ? [`${ESPN_CFB_URL}?dates=${ymd}`] : [ESPN_CFB_URL];
    const seen = new Set();
    const games = [];
    for (const url of urls) {
      const res = await fetch(url, {headers: ESPN_HEADERS});
      if (!res.ok) { logger.warn(`ESPN CFB API ${res.status} ${url}`); continue; }
      const data = await res.json();
      for (const e of data.events || []) {
        const st = e.competitions?.[0]?.status?.type;
        if (!isActuallyFinal(st)) continue;
        const comp = e.competitions[0];
        const comps = comp.competitors || [];
        const away = comps.find((c) => c.homeAway === "away") || {};
        const home = comps.find((c) => c.homeAway === "home") || {};
        const awayAbbr = away.team?.abbreviation || "";
        const homeAbbr = home.team?.abbreviation || "";
        const awayName = away.team?.displayName || awayAbbr;
        const homeName = home.team?.displayName || homeAbbr;
        const g = {
          dateET: espnEventDateET(e),
          awayCode: (resolveCFBTeam(awayName) || resolveCFBTeam(awayAbbr) || "").toLowerCase()
            || awayAbbr.toLowerCase(),
          homeCode: (resolveCFBTeam(homeName) || resolveCFBTeam(homeAbbr) || "").toLowerCase()
            || homeAbbr.toLowerCase(),
          awayTeam: awayName,
          homeTeam: homeName,
          awayScore: parseInt(away.score) || 0,
          homeScore: parseInt(home.score) || 0,
        };
        const k = `${g.dateET || ""}|${g.awayCode}|${g.homeCode}`;
        if (seen.has(k)) continue;
        seen.add(k);
        games.push(g);
      }
      if (games.length) break;
    }
    return games;
  } catch (e) {
    logger.error("ESPN CFB fetch error:", e.message);
    return [];
  }
}

function matchCfbGame(pick, cfbFinalGames) {
  const rawKey = (pick.gameKey || "").replace(/^CFB:/, "");
  const parts = rawKey.split("_");
  const dated = cfbFinalGames.filter((g) =>
    !pick.date || (g.dateET != null && g.dateET === pick.date),
  );
  let matchingGame = null;
  if (parts.length === 2) {
    matchingGame = dated.find((g) =>
      g.awayCode === parts[0] && g.homeCode === parts[1],
    );
    if (!matchingGame) {
      const flipped = dated.find((g) =>
        g.awayCode === parts[1] && g.homeCode === parts[0],
      );
      if (flipped) {
        matchingGame = {
          ...flipped,
          awayScore: flipped.homeScore,
          homeScore: flipped.awayScore,
        };
      }
    }
  }
  if (!matchingGame) {
    for (const g of dated) {
      if (cfbTeamsMatch(pick.away, g.awayTeam) && cfbTeamsMatch(pick.home, g.homeTeam)) {
        matchingGame = g;
        break;
      }
      if (teamNamesMatch(pick.away, g.awayTeam) && teamNamesMatch(pick.home, g.homeTeam)) {
        matchingGame = g;
        break;
      }
    }
  }
  return matchingGame;
}

async function fetchSOCFinalGames(dateStr) {
  const ymd = dateStr ? `?dates=${dateStr.replace(/-/g, "")}` : "";
  const games = [];
  for (const base of ESPN_SOC_URLS) {
    try {
      const res = await fetch(`${base}${ymd}`, {headers: ESPN_HEADERS});
      if (!res.ok) { logger.warn(`ESPN SOC API ${res.status} (${base})`); continue; }
      const data = await res.json();
      for (const e of data.events || []) {
        if (!isActuallyFinal(e.competitions?.[0]?.status?.type)) continue;
        const comp = e.competitions[0];
        const comps = comp.competitors || [];
        const away = comps.find((c) => c.homeAway === "away") || {};
        const home = comps.find((c) => c.homeAway === "home") || {};
        const awayName = away.team?.displayName || away.team?.name || "";
        const homeName = home.team?.displayName || home.team?.name || "";
        const stName = comp.status?.type?.name || "";
        const wentBeyond90 =
          stName === "STATUS_FINAL_AET" || stName === "STATUS_FINAL_PEN";
        games.push({
          awayCode: (resolveSOCCode(awayName) || "").toLowerCase(),
          homeCode: (resolveSOCCode(homeName) || "").toLowerCase(),
          awayTeam: awayName,
          homeTeam: homeName,
          awayScore: parseInt(away.score) || 0,
          homeScore: parseInt(home.score) || 0,
          wentBeyond90,
        });
      }
    } catch (e) {
      logger.error("ESPN SOC fetch error:", e.message);
    }
  }
  return games;
}

/**
 * UFC fight card via ESPN MMA scoreboard.
 * One event = full card; each competition = one bout.
 * Competitors use athlete.displayName; homeAway is usually null.
 * Winner → synthetic 1/0 scores. No Contest (neither winner) skipped.
 */
async function fetchUFCFinalFights(dateStr) {
  try {
    const ymd = dateStr ? `?dates=${dateStr.replace(/-/g, "")}` : "";
    const res = await fetch(`${ESPN_UFC_URL}${ymd}`, {headers: ESPN_HEADERS});
    if (!res.ok) { logger.warn(`ESPN UFC API ${res.status}`); return []; }
    const data = await res.json();
    const fights = [];
    for (const ev of data.events || []) {
      const cardDateET = espnEventDateET(ev);
      for (const comp of ev.competitions || []) {
        const st = comp.status?.type;
        if (!isActuallyFinal(st)) continue;
        const comps = comp.competitors || [];
        if (comps.length < 2) continue;
        const fighterName = (c) =>
          c.athlete?.displayName || c.team?.displayName || c.team?.name || "";
        const f0 = fighterName(comps[0]);
        const f1 = fighterName(comps[1]);
        const w0 = comps[0].winner === true;
        const w1 = comps[1].winner === true;
        if (!w0 && !w1) continue; // NC — stay PENDING
        const code0 = resolveUFCFighter(f0);
        const code1 = resolveUFCFighter(f1);
        if (!code0 || !code1) continue;
        fights.push({
          dateET: espnEventDateET(comp) || cardDateET,
          awayCode: code0,
          homeCode: code1,
          awayFighter: f0,
          homeFighter: f1,
          awayTeam: f0,
          homeTeam: f1,
          awayScore: w0 ? 1 : 0,
          homeScore: w1 ? 1 : 0,
        });
      }
    }
    return fights;
  } catch (e) {
    logger.error("ESPN UFC fetch error:", e.message);
    return [];
  }
}

function normalizeATPPlayer(s) {
  return String(s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function resolveATPPlayer(raw) {
  if (!raw) return null;
  const cleaned = String(raw).replace(/\s*\([^)]*\)\s*/g, " ").replace(/\s+/g, " ").trim();
  const n = normalizeATPPlayer(cleaned);
  if (!n || n.length < 3) return null;
  return n;
}

function playersMatchATP(rawA, rawB) {
  const a = resolveATPPlayer(rawA);
  const b = resolveATPPlayer(rawB);
  return !!(a && b && a === b);
}

function isGradableATPMainML(pos) {
  if (!pos) return false;
  const mt = (pos.marketType || pos.market || "ml").toString().toLowerCase();
  if (mt && mt !== "ml" && mt !== "moneyline" && mt !== "h2h") return false;
  const title = String(pos.title || "");
  if (/\b(set\s*\d|first\s+set|spread|handicap|o\/u|total\s+sets)\b/i.test(title)) return false;
  return true;
}

async function fetchATPFinalMatches(dateStr) {
  try {
    const ymd = dateStr ? `?dates=${String(dateStr).replace(/-/g, "")}` : "";
    const res = await fetch(`${ESPN_ATP_URL}${ymd}`);
    if (!res.ok) { logger.warn(`ESPN ATP API ${res.status}`); return []; }
    const data = await res.json();
    const matches = [];
    for (const ev of data.events || []) {
      const groups = ev.groupings?.length ? ev.groupings : [{ competitions: ev.competitions || [] }];
      for (const group of groups) {
        const groupSlug = group.grouping?.slug || "";
        if (groupSlug && groupSlug !== "mens-singles") continue;
        for (const comp of group.competitions || []) {
          const typeSlug = comp.type?.slug || "";
          if (typeSlug && typeSlug !== "mens-singles") continue;
          const st = comp.status?.type;
          const name = st?.name || "";
          if (name.startsWith("STATUS_POSTPONED") || name.startsWith("STATUS_CANCELED")
            || name.startsWith("STATUS_CANCELLED") || name.startsWith("STATUS_SUSPENDED")) continue;
          if (st?.state !== "post" && !st?.completed && !name.startsWith("STATUS_FINAL")) continue;
          const comps = comp.competitors || [];
          if (comps.length < 2) continue;
          const nameOf = (c) => c.athlete?.displayName || c.athlete?.fullName || "";
          const a = comps.find((c) => c.homeAway === "away") || comps[0];
          const h = comps.find((c) => c.homeAway === "home") || comps[1];
          const aName = nameOf(a);
          const hName = nameOf(h);
          const aCode = resolveATPPlayer(aName);
          const hCode = resolveATPPlayer(hName);
          if (!aCode || !hCode) continue;
          if (a.winner !== true && h.winner !== true) continue;
          const dateET = espnEventDateET(comp) || espnEventDateET(ev);
          matches.push({
            dateET,
            awayCode: aCode,
            homeCode: hCode,
            awayTeam: aName,
            homeTeam: hName,
            awayScore: a.winner === true ? 1 : 0,
            homeScore: h.winner === true ? 1 : 0,
          });
        }
      }
    }
    return matches;
  } catch (e) {
    logger.error("ESPN ATP fetch error:", e.message);
    return [];
  }
}

function resolveEsportsTeam(raw) {
  if (!raw) return null;
  const n = String(raw)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
  if (!n || n.length < 2) return null;
  return n;
}

const ESPORTS_GRADE_FILLER = new Set(["esports", "gaming", "team", "club"]);

function esportsGradeKey(raw) {
  const cleaned = String(raw || "")
    .replace(/\s*\([^)]*\)\s*/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return null;
  const words = cleaned
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  const kept = words.filter((w) => !ESPORTS_GRADE_FILLER.has(w));
  const n = (kept.length ? kept : words).join("");
  if (!n || n.length < 2) return null;
  return n;
}

function esportsTeamsMatch(a, b) {
  const x = esportsGradeKey(a);
  const y = esportsGradeKey(b);
  return !!(x && y && x === y);
}

function teamsFromBo3Slug(slug) {
  const s = String(slug || "").toLowerCase();
  const m = s.match(/^(.*?)-vs-(.+)-(\d{2})-(\d{2})-(\d{4})(?:-\d+)?$/);
  if (!m) return null;
  const a = m[1].replace(/-/g, " ").trim();
  const b = m[2].replace(/-/g, " ").trim();
  if (!resolveEsportsTeam(a) || !resolveEsportsTeam(b)) return null;
  return [a, b];
}

function isGradableEsportsMainML(pos) {
  if (!pos) return false;
  const sport = String(pos.sport || "").toUpperCase();
  if (sport !== "CS2" && sport !== "LOL") return false;
  const mt = (pos.marketType || pos.market || "ml").toString().toLowerCase();
  if (mt && mt !== "ml" && mt !== "moneyline" && mt !== "h2h") return false;
  const slug = String(pos.slug || pos.eventSlug || "").toLowerCase();
  if (slug.startsWith("cs2-") || slug.startsWith("lol-")) {
    const main = /^(cs2|lol)-.+-\d{4}-\d{2}-\d{2}$/.test(slug);
    if (!main) return false;
  }
  const title = String(pos.title || "");
  if (/\b(map\s*\d+|game\s*\d+|o\/u|handicap|odd\/even|baron|dragon)\b/i.test(title)) return false;
  return true;
}

const BO3_DISC = { CS2: 1, LOL: 3 };

const settledSlugCache = new Map();
const settledEventCache = new Map();

async function slugForBooklessPick(pick) {
  const own = mainSlug(pick.sport, pick.slug || pick.eventSlug);
  if (own) return own;
  const raw = String(pick.gameKey || "").replace(/^(ATP|CS2|LOL):/, "");
  if (!raw || !pick.date) return "";
  const key = `${pick.sport}|${pick.date}|${raw}`;
  if (settledSlugCache.has(key)) return settledSlugCache.get(key);
  let slug = "";
  try {
    const snap = await admin.firestore()
      .collection("sharp_action_positions")
      .where("gameKey", "==", raw)
      .limit(25)
      .get();
    for (const doc of snap.docs) {
      const d = doc.data() || {};
      if (d.sport !== pick.sport || String(d.date) !== String(pick.date)) continue;
      const found = mainSlug(pick.sport, d.slug || d.eventSlug);
      if (found) { slug = found; break; }
    }
  } catch (e) {
    logger.warn(`slug lookup ${key}: ${e.message}`);
  }
  settledSlugCache.set(key, slug);
  return slug;
}

async function polymarketGameForPick(pick) {
  const sport = String(pick?.sport || "");
  if (sport !== "ATP" && sport !== "CS2" && sport !== "LOL") return null;
  const tip = Number(pick.commenceTime);
  if (Number.isFinite(tip) && tip > Date.now()) return null;
  const slug = await slugForBooklessPick(pick);
  if (!slug) return null;
  if (!settledEventCache.has(slug)) {
    settledEventCache.set(slug, (async () => {
      try {
        const res = await fetch(`https://gamma-api.polymarket.com/events?slug=${encodeURIComponent(slug)}`, {
          headers: { Accept: "application/json", "User-Agent": "nhl-savant" },
        });
        if (!res.ok) return null;
        const data = await res.json();
        const event = Array.isArray(data) ? data[0] : data;
        return settledMoneyline(event);
      } catch (e) {
        logger.warn(`Polymarket settled ${slug}: ${e.message}`);
        return null;
      }
    })());
  }
  const settlement = await settledEventCache.get(slug);
  if (!settlement) settledEventCache.delete(slug);
  const game = gameFromSettlement(pick, settlement);
  if (game) {
    logger.info(settlement.voided
      ? `Polymarket voided ${slug}`
      : `Polymarket settled ${slug} → ${settlement.winner}`);
  }
  return game;
}

async function fetchEsportsFinalMatches(sport, dateStr) {
  const disc = BO3_DISC[sport];
  if (!disc || !dateStr) return [];
  const matches = [];
  try {
    for (let page = 0; page < 12; page++) {
      const params = new URLSearchParams({
        "filter[matches.discipline_id][eq]": String(disc),
        "filter[matches.status][eq]": "finished",
        "page[limit]": "50",
        "page[offset]": String(page * 50),
        sort: "-start_date",
      });
      const res = await fetch(`https://api.bo3.gg/api/v1/matches?${params}`, {
        headers: { Accept: "application/json", "User-Agent": "nhl-savant" },
      });
      if (!res.ok) break;
      const data = await res.json();
      const rows = data.results || [];
      if (!rows.length) break;
      let older = 0;
      for (const m of rows) {
        const dateET = m.start_date
          ? new Date(m.start_date).toLocaleDateString("en-CA", { timeZone: "America/New_York" })
          : null;
        if (!dateET) continue;
        if (dateET < dateStr) { older++; continue; }
        if (dateET !== dateStr) continue;
        let n1 = m.bet_updates?.team_1?.name;
        let n2 = m.bet_updates?.team_2?.name;
        if (!n1 || !n2) {
          const fromSlug = teamsFromBo3Slug(m.slug);
          if (fromSlug) [n1, n2] = fromSlug;
        }
        if (!n1 || !n2 || !m.winner_team_id) continue;
        const t1 = m.winner_team_id === m.team1_id;
        const t2 = m.winner_team_id === m.team2_id;
        if (t1 === t2) continue;
        const aCode = resolveEsportsTeam(n1);
        const hCode = resolveEsportsTeam(n2);
        if (!aCode || !hCode) continue;
        matches.push({
          dateET,
          awayCode: aCode,
          homeCode: hCode,
          awayTeam: n1,
          homeTeam: n2,
          awayScore: t1 ? 1 : 0,
          homeScore: t2 ? 1 : 0,
        });
      }
      const oldest = rows[rows.length - 1].start_date
        ? new Date(rows[rows.length - 1].start_date).toLocaleDateString("en-CA", { timeZone: "America/New_York" })
        : null;
      if ((oldest && oldest < dateStr) || older === rows.length) break;
    }
    return matches;
  } catch (e) {
    logger.error(`BO3 ${sport} fetch error:`, e.message);
    return [];
  }
}

/**
 * Scheduled function: Updates bet results with game outcomes
 */
exports.updateBetResults = onSchedule({
  schedule: "every 10 minutes",
  timeZone: "America/New_York",
  memory: "256MiB",
  timeoutSeconds: 120,
  maxInstances: 10,
}, async () => {
  logger.info("Starting bet result update...");
  const { cbbTeamsMatch } = await import("./cbbTeams.mjs");

  try {
    const betsSnapshot = await admin.firestore()
        .collection("bets")
        .where("status", "==", "PENDING")
        .get();

    // ─── Grade NHL bets from live_scores ───────────────────────────────
    const liveScoresDoc = await admin.firestore()
        .collection("live_scores")
        .doc("current")
        .get();

    const liveGames = liveScoresDoc.data()?.games || [];
    const finalGames = liveGames.filter((g) => g.status === "FINAL");
    logger.info(`Found ${finalGames.length} FINAL NHL games`);

    if (!betsSnapshot.empty && finalGames.length > 0) {
      logger.info(`Found ${betsSnapshot.size} pending bets`);
      let updatedCount = 0;

      for (const betDoc of betsSnapshot.docs) {
        const bet = betDoc.data();
        const betId = betDoc.id;

        const matchingGame = finalGames.find((g) =>
          g.awayTeam === bet.game.awayTeam && g.homeTeam === bet.game.homeTeam,
        );

        if (!matchingGame) {
          continue;
        }

        logger.info(`Updating bet ${betId}: ${bet.bet.pick} for ${matchingGame.awayTeam} @ ${matchingGame.homeTeam} (${matchingGame.awayScore}-${matchingGame.homeScore})`);

        const outcome = calculateOutcome(matchingGame, bet.bet);
        const units = bet.prediction?.dynamicUnits ||
          bet.prediction?.recommendedUnit || 1;
        const profit = calculateProfit(outcome, bet.bet.odds, units);

        await admin.firestore()
            .collection("bets")
            .doc(betId)
            .update({
              "result.awayScore": matchingGame.awayScore,
              "result.homeScore": matchingGame.homeScore,
              "result.totalScore": matchingGame.totalScore,
              "result.winner": matchingGame.awayScore > matchingGame.homeScore ? "AWAY" : "HOME",
              "result.outcome": outcome,
              "result.profit": profit,
              "result.units": units,
              "result.fetched": true,
              "result.fetchedAt": admin.firestore.FieldValue.serverTimestamp(),
              "result.source": "NHL_API",
              "result.periodType": matchingGame.periodType || "REG",
              "status": "COMPLETED",
            });

        updatedCount++;
        logger.info(`✅ Updated ${betId}: ${outcome} @ ${units}u → ${profit > 0 ? "+" : ""}${profit.toFixed(2)}u`);
      }

      logger.info(`Finished: Updated ${updatedCount} bets`);
    }

    // ─── Fetch scores for all grading (ML, spread, total) ────────────
    // Build date string for NCAA API (today ET)
    const nowET = new Date().toLocaleString("en-US", {
      timeZone: "America/New_York",
    });
    const etDate = new Date(nowET);

    // Collect all PENDING docs from all three collections
    const sfSnapshot = await admin.firestore()
        .collection("sharpFlowPicks")
        .where("status", "==", "PENDING")
        .get();
    const spreadSnapshot = await admin.firestore()
        .collection("sharpFlowSpreads")
        .where("status", "==", "PENDING")
        .get();
    const totalSnapshot = await admin.firestore()
        .collection("sharpFlowTotals")
        .where("status", "==", "PENDING")
        .get();

    const allDocs = [
      ...sfSnapshot.docs,
      ...spreadSnapshot.docs,
      ...totalSnapshot.docs,
    ];

    const allSports = new Set();
    const allCbbDates = new Set();
    const allSocDates = new Set();
    const allUfcDates = new Set();
    const allAtpDates = new Set();
    const allCs2Dates = new Set();
    const allLolDates = new Set();
    const allNflDates = new Set();
    const allCfbDates = new Set();
    allDocs.forEach((d) => {
      const p = d.data();
      allSports.add(p.sport);
      if (p.sport === "CBB" && p.date) allCbbDates.add(p.date);
      if (p.sport === "SOC" && p.date) allSocDates.add(p.date);
      if (p.sport === "UFC" && p.date) allUfcDates.add(p.date);
      if (p.sport === "ATP" && p.date) allAtpDates.add(p.date);
      if (p.sport === "CS2" && p.date) allCs2Dates.add(p.date);
      if (p.sport === "LOL" && p.date) allLolDates.add(p.date);
      if (p.sport === "NFL" && p.date) allNflDates.add(p.date);
      if (p.sport === "CFB" && p.date) allCfbDates.add(p.date);
    });

    let cbbFinalByDate = {};
    if (allSports.has("CBB")) {
      for (const d of allCbbDates) {
        const games = await fetchNCAAFinalGames(d);
        cbbFinalByDate[d] = games;
        logger.info(`NCAA API: ${games.length} final CBB games for ${d}`);
      }
    }
    const cbbFinalGames = Object.values(cbbFinalByDate).flat();

    let mlbFinalGames = [];
    if (allSports.has("MLB")) {
      mlbFinalGames = await fetchMLBFinalGames();
      logger.info(`ESPN MLB API: ${mlbFinalGames.length} final MLB games`);
    }

    let nbaFinalGames = [];
    if (allSports.has("NBA")) {
      nbaFinalGames = await fetchNBAFinalGames();
      logger.info(`ESPN NBA API: ${nbaFinalGames.length} final NBA games`);
    }

    let wnbaFinalGames = [];
    if (allSports.has("WNBA")) {
      wnbaFinalGames = await fetchWNBAFinalGames();
      logger.info(`ESPN WNBA API: ${wnbaFinalGames.length} final WNBA games`);
    }

    let nflFinalGames = [];
    if (allSports.has("NFL")) {
      const nflDates = allNflDates.size ? [null, ...allNflDates] : [null];
      for (const d of nflDates) {
        const games = await fetchNFLFinalGames(d);
        nflFinalGames.push(...games);
        logger.info(`ESPN NFL API: ${games.length} final NFL games${d ? ` for ${d}` : ""}`);
      }
    }

    let cfbFinalGames = [];
    if (allSports.has("CFB")) {
      const cfbDates = allCfbDates.size ? [null, ...allCfbDates] : [null];
      for (const d of cfbDates) {
        const games = await fetchCFBFinalGames(d);
        cfbFinalGames.push(...games);
        logger.info(`ESPN CFB API: ${games.length} final CFB games${d ? ` for ${d}` : ""}`);
      }
    }

    let socFinalGames = [];
    if (allSports.has("SOC")) {
      for (const d of allSocDates) {
        const games = await fetchSOCFinalGames(d);
        socFinalGames.push(...games);
        logger.info(`ESPN SOC API: ${games.length} final World Cup games for ${d}`);
      }
    }

    let atpFinalGames = [];
    if (allSports.has("ATP")) {
      for (const d of allAtpDates) {
        const matches = await fetchATPFinalMatches(d);
        atpFinalGames.push(...matches);
        logger.info(`ESPN ATP API: ${matches.length} final singles matches for ${d}`);
      }
    }

    let cs2FinalGames = [];
    if (allSports.has("CS2")) {
      for (const d of allCs2Dates) {
        const matches = await fetchEsportsFinalMatches("CS2", d);
        cs2FinalGames.push(...matches);
        logger.info(`BO3 CS2: ${matches.length} final matches for ${d}`);
      }
    }

    let lolFinalGames = [];
    if (allSports.has("LOL")) {
      for (const d of allLolDates) {
        const matches = await fetchEsportsFinalMatches("LOL", d);
        lolFinalGames.push(...matches);
        logger.info(`BO3 LoL: ${matches.length} final matches for ${d}`);
      }
    }

    let ufcFinalGames = [];
    if (allSports.has("UFC")) {
      for (const d of allUfcDates) {
        const fights = await fetchUFCFinalFights(d);
        ufcFinalGames.push(...fights);
        logger.info(`ESPN UFC API: ${fights.length} final fights for ${d}`);
      }
    }

    // ─── Grade Sharp Flow ML Picks ───────────────────────────────────
    try {
      if (!sfSnapshot.empty) {
        logger.info(`Found ${sfSnapshot.size} pending Sharp Flow ML picks`);
        let sfGraded = 0;

        for (const sfDoc of sfSnapshot.docs) {
          const pick = sfDoc.data();
          const sport = pick.sport;

          if (pick.commenceTime && pick.commenceTime > Date.now()) continue;

          let matchingGame = null;
          let settledOnPolymarket = false;

          if (sport === "NHL") {
            // Strip sport prefix if present
            const rawKey = (pick.gameKey || "").replace(/^NHL:/, "");
            const parts = rawKey.split("_");
            if (parts.length !== 2) continue;
            const awayAbbrev =
              ABBREV_MAP[parts[0]] || parts[0].toUpperCase();
            const homeAbbrev =
              ABBREV_MAP[parts[1]] || parts[1].toUpperCase();

            matchingGame = finalGames.find((g) =>
              g.awayTeam === awayAbbrev && g.homeTeam === homeAbbrev,
            );
          } else if (sport === "CBB") {
            // Catalog id, not a prefix. "UIC" is the Flames. "Georgia" is not Georgia Southern.
            for (const g of cbbFinalGames) {
              if (pick.date && g.dateET && g.dateET !== pick.date) continue;
              const normalMatch =
                cbbTeamsMatch(pick.away, g.awayTeam) &&
                cbbTeamsMatch(pick.home, g.homeTeam);
              const reversedMatch =
                cbbTeamsMatch(pick.away, g.homeTeam) &&
                cbbTeamsMatch(pick.home, g.awayTeam);

              if (normalMatch) {
                matchingGame = {
                  awayScore: g.awayScore,
                  homeScore: g.homeScore,
                };
                break;
              }
              if (reversedMatch) {
                matchingGame = {
                  awayScore: g.homeScore,
                  homeScore: g.awayScore,
                };
                break;
              }
            }
          } else if (sport === "MLB") {
            const rawKey = (pick.gameKey || "").replace(/^MLB:/, "");
            const parts = rawKey.split("_");
            if (parts.length === 2) {
              matchingGame = mlbFinalGames.find((g) =>
                g.awayCode === parts[0] && g.homeCode === parts[1],
              );
            }
            // Fallback: fuzzy match on team display names
            if (!matchingGame) {
              for (const g of mlbFinalGames) {
                if (teamNamesMatch(pick.away, g.awayTeam) &&
                    teamNamesMatch(pick.home, g.homeTeam)) {
                  matchingGame = g;
                  break;
                }
              }
            }
          } else if (sport === "NBA") {
            const rawKey = (pick.gameKey || "").replace(/^NBA:/, "");
            const parts = rawKey.split("_");
            if (parts.length === 2) {
              matchingGame = nbaFinalGames.find((g) =>
                g.awayCode === parts[0] && g.homeCode === parts[1],
              );
            }
            if (!matchingGame) {
              for (const g of nbaFinalGames) {
                if (teamNamesMatch(pick.away, g.awayTeam) &&
                    teamNamesMatch(pick.home, g.homeTeam)) {
                  matchingGame = g;
                  break;
                }
              }
            }
          } else if (sport === "WNBA") {
            const rawKey = (pick.gameKey || "").replace(/^WNBA:/, "");
            const parts = rawKey.split("_");
            const dated = wnbaFinalGames.filter((g) =>
              !pick.date || (g.dateET != null && g.dateET === pick.date),
            );
            if (parts.length === 2) {
              matchingGame = dated.find((g) =>
                g.awayCode === parts[0] && g.homeCode === parts[1],
              );
            }
            if (!matchingGame) {
              for (const g of dated) {
                if (wnbaTeamsMatch(pick.away, g.awayTeam) &&
                    wnbaTeamsMatch(pick.home, g.homeTeam)) {
                  matchingGame = g;
                  break;
                }
                if (teamNamesMatch(pick.away, g.awayTeam) &&
                    teamNamesMatch(pick.home, g.homeTeam)) {
                  matchingGame = g;
                  break;
                }
              }
            }
          } else if (sport === "NFL") {
            const rawKey = (pick.gameKey || "").replace(/^NFL:/, "");
            const parts = rawKey.split("_");
            const dated = nflFinalGames.filter((g) =>
              !pick.date || (g.dateET != null && g.dateET === pick.date),
            );
            if (parts.length === 2) {
              matchingGame = dated.find((g) =>
                g.awayCode === parts[0] && g.homeCode === parts[1],
              );
            }
            if (!matchingGame) {
              for (const g of dated) {
                if (nflTeamsMatch(pick.away, g.awayTeam) &&
                    nflTeamsMatch(pick.home, g.homeTeam)) {
                  matchingGame = g;
                  break;
                }
                if (teamNamesMatch(pick.away, g.awayTeam) &&
                    teamNamesMatch(pick.home, g.homeTeam)) {
                  matchingGame = g;
                  break;
                }
              }
            }
          } else if (sport === "CFB") {
            matchingGame = matchCfbGame(pick, cfbFinalGames);
          } else if (sport === "SOC") {
            const rawKey = (pick.gameKey || "").replace(/^SOC:/, "");
            const parts = rawKey.split("_");
            if (parts.length === 2) {
              matchingGame = socFinalGames.find((g) =>
                g.awayCode === parts[0] && g.homeCode === parts[1],
              );
              // ESPN home/away may not match our key order — flip scores
              if (!matchingGame) {
                const flipped = socFinalGames.find((g) =>
                  g.awayCode === parts[1] && g.homeCode === parts[0],
                );
                if (flipped) {
                  matchingGame = {
                    awayScore: flipped.homeScore,
                    homeScore: flipped.awayScore,
                    wentBeyond90: flipped.wentBeyond90,
                  };
                }
              }
            }
          } else if (sport === "ATP") {
            if (!isGradableATPMainML(pick)) continue;
            const rawKey = (pick.gameKey || "").replace(/^ATP:/, "");
            const parts = rawKey.split("_");
            if (parts.length < 2) continue;
            const dated = atpFinalGames.filter((g) =>
              !pick.date || (g.dateET != null && g.dateET === pick.date),
            );
            for (const g of dated) {
              if (g.awayCode === parts[0] && g.homeCode === parts[1]) {
                matchingGame = g;
                break;
              }
              if (g.awayCode === parts[1] && g.homeCode === parts[0]) {
                matchingGame = { ...g, awayScore: g.homeScore, homeScore: g.awayScore };
                break;
              }
            }
            if (!matchingGame) {
              for (const g of dated) {
                if (playersMatchATP(pick.away, g.awayTeam) && playersMatchATP(pick.home, g.homeTeam)) {
                  matchingGame = g;
                  break;
                }
                if (playersMatchATP(pick.away, g.homeTeam) && playersMatchATP(pick.home, g.awayTeam)) {
                  matchingGame = { ...g, awayScore: g.homeScore, homeScore: g.awayScore };
                  break;
                }
              }
            }
          } else if (sport === "CS2" || sport === "LOL") {
            if (!isGradableEsportsMainML(pick)) continue;
            const rawKey = (pick.gameKey || "").replace(/^(CS2|LOL):/, "");
            const parts = rawKey.split("_");
            if (parts.length < 2) continue;
            const pool = sport === "CS2" ? cs2FinalGames : lolFinalGames;
            const dated = pool.filter((g) =>
              !pick.date || (g.dateET != null && g.dateET === pick.date),
            );
            for (const g of dated) {
              if (g.awayCode === parts[0] && g.homeCode === parts[1]) {
                matchingGame = g;
                break;
              }
              if (g.awayCode === parts[1] && g.homeCode === parts[0]) {
                matchingGame = { ...g, awayScore: g.homeScore, homeScore: g.awayScore };
                break;
              }
            }
            if (!matchingGame) {
              for (const g of dated) {
                if (esportsTeamsMatch(pick.away, g.awayTeam) && esportsTeamsMatch(pick.home, g.homeTeam)) {
                  matchingGame = g;
                  break;
                }
                if (esportsTeamsMatch(pick.away, g.homeTeam) && esportsTeamsMatch(pick.home, g.awayTeam)) {
                  matchingGame = { ...g, awayScore: g.homeScore, homeScore: g.awayScore };
                  break;
                }
              }
            }
          } else if (sport === "UFC") {
            if (!isGradableUFCMainML(pick)) continue;
            const rawKey = (pick.gameKey || "").replace(/^UFC:/, "");
            const parts = rawKey.split("_");
            if (parts.length < 2) continue;
            const dated = ufcFinalGames.filter((g) =>
              !pick.date || (g.dateET != null && g.dateET === pick.date),
            );
            for (const g of dated) {
              if (g.awayCode === parts[0] && g.homeCode === parts[1]) {
                matchingGame = g;
                break;
              }
              if (g.awayCode === parts[1] && g.homeCode === parts[0]) {
                matchingGame = {
                  ...g,
                  awayScore: g.homeScore,
                  homeScore: g.awayScore,
                };
                break;
              }
            }
            if (!matchingGame) {
              for (const g of dated) {
                if (fightersMatch(pick.away, g.awayFighter) &&
                    fightersMatch(pick.home, g.homeFighter)) {
                  matchingGame = g;
                  break;
                }
                if (fightersMatch(pick.away, g.homeFighter) &&
                    fightersMatch(pick.home, g.awayFighter)) {
                  matchingGame = {
                    ...g,
                    awayScore: g.homeScore,
                    homeScore: g.awayScore,
                  };
                  break;
                }
              }
            }
            // No decisive winner (shouldn't reach here after NC skip) — stay PENDING
            if (matchingGame &&
                matchingGame.awayScore === matchingGame.homeScore) {
              matchingGame = null;
            }
          } else if (sport === "CFB") {
            matchingGame = matchCfbGame(pick, cfbFinalGames);
          }

          if (!matchingGame && (sport === "ATP" || sport === "CS2" || sport === "LOL")) {
            matchingGame = await polymarketGameForPick(pick);
            settledOnPolymarket = !!matchingGame;
          }

          if (!matchingGame) continue;

          // SOC knockout: a match that reached extra time / penalties was a
          // draw at 90 min, so the 3-way market settles DRAW regardless of the
          // ET-inflated score. (wentBeyond90 is only ever set for SOC games.)
          const winner = matchingGame.wentBeyond90 ? "draw" :
            matchingGame.awayScore > matchingGame.homeScore ?
            "away" : matchingGame.homeScore > matchingGame.awayScore ?
            "home" : "draw";

          logger.info(
              `📊 ${sport}: ${pick.away} (${matchingGame.awayScore}) @ ` +
              `${pick.home} (${matchingGame.homeScore})`,
          );

          if (pick.sides) {
            const updates = {
              "result.awayScore": matchingGame.awayScore,
              "result.homeScore": matchingGame.homeScore,
              "result.winner": winner,
              "result.source": settledOnPolymarket ? "POLYMARKET" :
                sport === "NHL" ? "NHL_API" :
                sport === "CBB" ? "NCAA_API" :
                sport === "NBA" ? "ESPN_NBA_API" :
                sport === "WNBA" ? "ESPN_WNBA_API" :
                sport === "NFL" ? "ESPN_NFL_API" :
                sport === "CFB" ? "ESPN_CFB_API" :
                sport === "SOC" ? "ESPN_SOC_API" :
                sport === "UFC" ? "ESPN_UFC_API" :
                sport === "ATP" ? "ESPN_ATP_API" :
                sport === "CS2" ? "BO3_CS2" :
                sport === "LOL" ? "BO3_LOL" : "ESPN_MLB_API",
            };
            let allSidesGraded = true;

            for (const [side, sideData] of Object.entries(pick.sides)) {
              if (sideData.status === "COMPLETED") continue;

              const sideUpper = side === "away" ? "AWAY" :
                side === "draw" ? "DRAW" : "HOME";
              const outcome = matchingGame.voided ? "PUSH" : calculateOutcome(matchingGame, {
                market: "MONEYLINE",
                side: sideUpper,
              });
              // CANONICAL bet size under AGS-Unified v9: finalUnits is the
              // single source of truth — written every cycle by the cron
              // (syncPickStateAuthoritative.js) and frozen at T-15. It
              // already encodes the AGS tier × sizing ladder (ELITE 2.0×,
              // PREMIUM 1.5×, LOCK 1.1×, LEAN 0.5×, WEAK 0.2×, FADE 0.0×).
              // Legacy docs (pre-finalUnits) fall back through
              // v8_agsUnitsApplied → peak.units. ?? (not ||) so a hard-mute
              // 0u play stays at 0u instead of cascading to peak.units.
              const units = sideData.finalUnits
                ?? sideData.v8_agsUnitsApplied
                ?? sideData.peak?.units
                ?? sideData.lock?.units
                ?? 0;
              const odds = lockedBetOdds(sideData);
              // A play is "tracked" (0u, MUTED display) ONLY when AGS-U
              // hard-muted it — i.e. cron stamped 0 units. Do NOT treat
              // LEAN-tier or any other shipped tier as automatic tracked,
              // because under v9 LEAN ships at 0.5× (non-zero) units.
              const isTracked = !units;
              const profit = isTracked ? 0 :
                calculateProfit(outcome, odds, units);
              const team = sideData.team || side;

              updates[`sides.${side}.status`] = "COMPLETED";
              updates[`sides.${side}.result.outcome`] = outcome;
              updates[`sides.${side}.result.profit`] =
                parseFloat(profit.toFixed(2));
              updates[`sides.${side}.result.tracked`] = isTracked;
              updates[`sides.${side}.result.gradedAt`] =
                admin.firestore.FieldValue.serverTimestamp();

              // CLV: locked ticket vs the close. Peak is the flagged number, not the bet.
              const betOddsForCLV = lockedBetOdds(sideData);
              const closeOdds = sideData.closingOdds;
              if (betOddsForCLV && closeOdds) {
                const lockProb = impliedProbability(betOddsForCLV);
                const closeProb = impliedProbability(closeOdds);
                if (lockProb != null && closeProb != null) {
                  const clv = +(closeProb - lockProb).toFixed(4);
                  updates[`sides.${side}.result.clv`] = clv;
                  updates[`sides.${side}.result.lockProb`] =
                    +lockProb.toFixed(4);
                  updates[`sides.${side}.result.closeProb`] =
                    +closeProb.toFixed(4);
                }
              }

              sfGraded++;
              logger.info(
                  `🔒 ${sport}: ${team} ML ${odds} (${units}u) → ` +
                  `${outcome} (${profit >= 0 ? "+" : ""}` +
                  `${profit.toFixed(2)}u)`,
              );
            }

            for (const [side, sideData] of Object.entries(pick.sides)) {
              if (sideData.status !== "COMPLETED" &&
                !updates[`sides.${side}.status`]) {
                allSidesGraded = false;
              }
            }

            if (allSidesGraded) {
              updates["status"] = "COMPLETED";
            }

            await sfDoc.ref.update(updates);
          } else {
            // Legacy flat format
            const side = pick.consensusSide === "away" ? "AWAY" : "HOME";
            const outcome = calculateOutcome(matchingGame, {
              market: "MONEYLINE",
              side: side,
            });
            const units = pick.units || 1;
            const profit = calculateProfit(outcome, pick.odds, units);

            await sfDoc.ref.update({
              "result.outcome": outcome,
              "result.awayScore": matchingGame.awayScore,
              "result.homeScore": matchingGame.homeScore,
              "result.winner": winner,
              "result.profit": parseFloat(profit.toFixed(2)),
              "result.source": sport === "NHL" ? "NHL_API" :
                sport === "CBB" ? "NCAA_API" :
                sport === "NBA" ? "ESPN_NBA_API" :
                sport === "WNBA" ? "ESPN_WNBA_API" :
                sport === "NFL" ? "ESPN_NFL_API" :
                sport === "CFB" ? "ESPN_CFB_API" :
                sport === "SOC" ? "ESPN_SOC_API" :
                sport === "UFC" ? "ESPN_UFC_API" :
                sport === "ATP" ? "ESPN_ATP_API" :
                sport === "CS2" ? "BO3_CS2" :
                sport === "LOL" ? "BO3_LOL" : "ESPN_MLB_API",
              "result.gradedAt":
                admin.firestore.FieldValue.serverTimestamp(),
              "status": "COMPLETED",
            });

            sfGraded++;
            logger.info(
                `🔒 ${sport}: ${pick.consensusTeam} ML ${pick.odds} → ` +
                `${outcome} (${profit >= 0 ? "+" : ""}` +
                `${profit.toFixed(2)}u)`,
            );
          }
        }

        logger.info(`Sharp Flow: Graded ${sfGraded} ML picks`);
      }
    } catch (sfError) {
      logger.error("Error grading Sharp Flow ML picks:", sfError);
    }

    // ─── Grade Sharp Flow Spread Picks ────────────────────────────────
    try {
      if (!spreadSnapshot.empty) {
        logger.info(
            `Found ${spreadSnapshot.size} pending spread picks`,
        );
        let spreadGraded = 0;

        for (const sfDoc of spreadSnapshot.docs) {
          const pick = sfDoc.data();
          const sport = pick.sport;
          if (pick.commenceTime && pick.commenceTime > Date.now()) continue;

          let matchingGame = null;
          if (sport === "NHL") {
            const rawKey = (pick.gameKey || "").replace(/^NHL:/, "");
            const parts = rawKey.split("_");
            if (parts.length !== 2) continue;
            const awayAbbrev = ABBREV_MAP[parts[0]] || parts[0].toUpperCase();
            const homeAbbrev = ABBREV_MAP[parts[1]] || parts[1].toUpperCase();
            matchingGame = finalGames.find(
                (g) => g.awayTeam === awayAbbrev && g.homeTeam === homeAbbrev,
            );
          } else if (sport === "CBB") {
            for (const g of Object.values(cbbFinalByDate || {}).flat()) {
              if (pick.date && g.dateET && g.dateET !== pick.date) continue;
              if (cbbTeamsMatch(pick.away, g.awayTeam) &&
                  cbbTeamsMatch(pick.home, g.homeTeam)) {
                matchingGame = {awayScore: g.awayScore, homeScore: g.homeScore};
                break;
              }
              if (cbbTeamsMatch(pick.away, g.homeTeam) &&
                  cbbTeamsMatch(pick.home, g.awayTeam)) {
                matchingGame = {awayScore: g.homeScore, homeScore: g.awayScore};
                break;
              }
            }
          } else if (sport === "MLB") {
            const rawKey = (pick.gameKey || "").replace(/^MLB:/, "");
            const parts = rawKey.split("_");
            if (parts.length === 2) {
              matchingGame = mlbFinalGames.find(
                  (g) => g.awayCode === parts[0] && g.homeCode === parts[1],
              );
            }
            if (!matchingGame) {
              for (const g of mlbFinalGames) {
                if (teamNamesMatch(pick.away, g.awayTeam) &&
                    teamNamesMatch(pick.home, g.homeTeam)) {
                  matchingGame = g;
                  break;
                }
              }
            }
          } else if (sport === "NBA") {
            const rawKey = (pick.gameKey || "").replace(/^NBA:/, "");
            const parts = rawKey.split("_");
            if (parts.length === 2) {
              matchingGame = nbaFinalGames.find(
                  (g) => g.awayCode === parts[0] && g.homeCode === parts[1],
              );
            }
            if (!matchingGame) {
              for (const g of nbaFinalGames) {
                if (teamNamesMatch(pick.away, g.awayTeam) &&
                    teamNamesMatch(pick.home, g.homeTeam)) {
                  matchingGame = g;
                  break;
                }
              }
            }
          } else if (sport === "WNBA") {
            const rawKey = (pick.gameKey || "").replace(/^WNBA:/, "");
            const parts = rawKey.split("_");
            const dated = wnbaFinalGames.filter((g) =>
              !pick.date || (g.dateET != null && g.dateET === pick.date),
            );
            if (parts.length === 2) {
              matchingGame = dated.find(
                  (g) => g.awayCode === parts[0] && g.homeCode === parts[1],
              );
            }
            if (!matchingGame) {
              for (const g of dated) {
                if (wnbaTeamsMatch(pick.away, g.awayTeam) &&
                    wnbaTeamsMatch(pick.home, g.homeTeam)) {
                  matchingGame = g;
                  break;
                }
                if (teamNamesMatch(pick.away, g.awayTeam) &&
                    teamNamesMatch(pick.home, g.homeTeam)) {
                  matchingGame = g;
                  break;
                }
              }
            }
          } else if (sport === "NFL") {
            const rawKey = (pick.gameKey || "").replace(/^NFL:/, "");
            const parts = rawKey.split("_");
            const dated = nflFinalGames.filter((g) =>
              !pick.date || (g.dateET != null && g.dateET === pick.date),
            );
            if (parts.length === 2) {
              matchingGame = dated.find(
                  (g) => g.awayCode === parts[0] && g.homeCode === parts[1],
              );
            }
            if (!matchingGame) {
              for (const g of dated) {
                if (nflTeamsMatch(pick.away, g.awayTeam) &&
                    nflTeamsMatch(pick.home, g.homeTeam)) {
                  matchingGame = g;
                  break;
                }
                if (teamNamesMatch(pick.away, g.awayTeam) &&
                    teamNamesMatch(pick.home, g.homeTeam)) {
                  matchingGame = g;
                  break;
                }
              }
            }
          } else if (sport === "CFB") {
            matchingGame = matchCfbGame(pick, cfbFinalGames);
          }

          if (!matchingGame) continue;
          const winner = matchingGame.awayScore > matchingGame.homeScore ?
            "away" : "home";

          if (pick.sides) {
            const updates = {
              "result.awayScore": matchingGame.awayScore,
              "result.homeScore": matchingGame.homeScore,
              "result.winner": winner,
              "result.source": "SPREAD_GRADER",
            };
            let allSidesGraded = true;

            for (const [side, sideData] of Object.entries(pick.sides)) {
              if (sideData.status === "COMPLETED") continue;
              const line = lockedBetLine(sideData);
              const sideUpper = side === "away" ? "AWAY" : "HOME";
              const outcome = calculateOutcome(matchingGame, {
                market: "PUCK_LINE",
                side: sideUpper,
                line: line,
              });
              // CANONICAL bet size — see ML grader above for full notes.
              // AGS-U v9: tracked iff hard-muted (units=0), never by tier.
              const units = sideData.finalUnits
                ?? sideData.v8_agsUnitsApplied
                ?? sideData.peak?.units
                ?? sideData.lock?.units
                ?? 0;
              const odds = lockedBetOdds(sideData);
              const isTracked = !units;
              const profit = isTracked ? 0 :
                calculateProfit(outcome, odds, units);

              updates[`sides.${side}.status`] = "COMPLETED";
              updates[`sides.${side}.result.outcome`] = outcome;
              updates[`sides.${side}.result.profit`] =
                parseFloat(profit.toFixed(2));
              updates[`sides.${side}.result.tracked`] = isTracked;
              updates[`sides.${side}.result.gradedAt`] =
                admin.firestore.FieldValue.serverTimestamp();

              const betOddsForCLV = lockedBetOdds(sideData);
              const closeOdds = sideData.closingOdds;
              if (betOddsForCLV && closeOdds) {
                const lockProb = impliedProbability(betOddsForCLV);
                const closeProb = impliedProbability(closeOdds);
                if (lockProb != null && closeProb != null) {
                  updates[`sides.${side}.result.clv`] =
                    +(closeProb - lockProb).toFixed(4);
                }
              }
              spreadGraded++;
              logger.info(
                  `🔒 ${sport} SPREAD: ${sideData.team} ${line} ` +
                  `${odds} (${units}u) → ${outcome}`,
              );
            }

            for (const [side, sideData] of Object.entries(pick.sides)) {
              if (sideData.status !== "COMPLETED" &&
                !updates[`sides.${side}.status`]) {
                allSidesGraded = false;
              }
            }
            if (allSidesGraded) updates["status"] = "COMPLETED";
            await sfDoc.ref.update(updates);
          }
        }
        logger.info(`Sharp Flow: Graded ${spreadGraded} spread picks`);
      }
    } catch (spreadError) {
      logger.error("Error grading spread picks:", spreadError);
    }

    // ─── Grade Sharp Flow Total (O/U) Picks ──────────────────────────
    try {
      if (!totalSnapshot.empty) {
        logger.info(
            `Found ${totalSnapshot.size} pending total picks`,
        );
        let totalGraded = 0;

        for (const sfDoc of totalSnapshot.docs) {
          const pick = sfDoc.data();
          const sport = pick.sport;
          if (pick.commenceTime && pick.commenceTime > Date.now()) continue;

          let matchingGame = null;
          if (sport === "NHL") {
            const rawKey = (pick.gameKey || "").replace(/^NHL:/, "");
            const parts = rawKey.split("_");
            if (parts.length !== 2) continue;
            const awayAbbrev = ABBREV_MAP[parts[0]] || parts[0].toUpperCase();
            const homeAbbrev = ABBREV_MAP[parts[1]] || parts[1].toUpperCase();
            matchingGame = finalGames.find(
                (g) => g.awayTeam === awayAbbrev && g.homeTeam === homeAbbrev,
            );
          } else if (sport === "CBB") {
            for (const g of Object.values(cbbFinalByDate || {}).flat()) {
              if (pick.date && g.dateET && g.dateET !== pick.date) continue;
              if (cbbTeamsMatch(pick.away, g.awayTeam) &&
                  cbbTeamsMatch(pick.home, g.homeTeam)) {
                matchingGame = {awayScore: g.awayScore, homeScore: g.homeScore};
                break;
              }
              if (cbbTeamsMatch(pick.away, g.homeTeam) &&
                  cbbTeamsMatch(pick.home, g.awayTeam)) {
                matchingGame = {awayScore: g.homeScore, homeScore: g.awayScore};
                break;
              }
            }
          } else if (sport === "MLB") {
            const rawKey = (pick.gameKey || "").replace(/^MLB:/, "");
            const parts = rawKey.split("_");
            if (parts.length === 2) {
              matchingGame = mlbFinalGames.find(
                  (g) => g.awayCode === parts[0] && g.homeCode === parts[1],
              );
            }
            if (!matchingGame) {
              for (const g of mlbFinalGames) {
                if (teamNamesMatch(pick.away, g.awayTeam) &&
                    teamNamesMatch(pick.home, g.homeTeam)) {
                  matchingGame = g;
                  break;
                }
              }
            }
          } else if (sport === "NBA") {
            const rawKey = (pick.gameKey || "").replace(/^NBA:/, "");
            const parts = rawKey.split("_");
            if (parts.length === 2) {
              matchingGame = nbaFinalGames.find(
                  (g) => g.awayCode === parts[0] && g.homeCode === parts[1],
              );
            }
            if (!matchingGame) {
              for (const g of nbaFinalGames) {
                if (teamNamesMatch(pick.away, g.awayTeam) &&
                    teamNamesMatch(pick.home, g.homeTeam)) {
                  matchingGame = g;
                  break;
                }
              }
            }
          } else if (sport === "WNBA") {
            const rawKey = (pick.gameKey || "").replace(/^WNBA:/, "");
            const parts = rawKey.split("_");
            const dated = wnbaFinalGames.filter((g) =>
              !pick.date || (g.dateET != null && g.dateET === pick.date),
            );
            if (parts.length === 2) {
              matchingGame = dated.find(
                  (g) => g.awayCode === parts[0] && g.homeCode === parts[1],
              );
            }
            if (!matchingGame) {
              for (const g of dated) {
                if (wnbaTeamsMatch(pick.away, g.awayTeam) &&
                    wnbaTeamsMatch(pick.home, g.homeTeam)) {
                  matchingGame = g;
                  break;
                }
                if (teamNamesMatch(pick.away, g.awayTeam) &&
                    teamNamesMatch(pick.home, g.homeTeam)) {
                  matchingGame = g;
                  break;
                }
              }
            }
          } else if (sport === "NFL") {
            const rawKey = (pick.gameKey || "").replace(/^NFL:/, "");
            const parts = rawKey.split("_");
            const dated = nflFinalGames.filter((g) =>
              !pick.date || (g.dateET != null && g.dateET === pick.date),
            );
            if (parts.length === 2) {
              matchingGame = dated.find(
                  (g) => g.awayCode === parts[0] && g.homeCode === parts[1],
              );
            }
            if (!matchingGame) {
              for (const g of dated) {
                if (nflTeamsMatch(pick.away, g.awayTeam) &&
                    nflTeamsMatch(pick.home, g.homeTeam)) {
                  matchingGame = g;
                  break;
                }
                if (teamNamesMatch(pick.away, g.awayTeam) &&
                    teamNamesMatch(pick.home, g.homeTeam)) {
                  matchingGame = g;
                  break;
                }
              }
            }
          } else if (sport === "CFB") {
            matchingGame = matchCfbGame(pick, cfbFinalGames);
          }

          if (!matchingGame) continue;

          if (pick.sides) {
            const updates = {
              "result.awayScore": matchingGame.awayScore,
              "result.homeScore": matchingGame.homeScore,
              "result.source": "TOTAL_GRADER",
            };
            let allSidesGraded = true;

            for (const [side, sideData] of Object.entries(pick.sides)) {
              if (sideData.status === "COMPLETED") continue;
              const line = lockedBetLine(sideData);
              const sideUpper = side === "over" ? "OVER" : "UNDER";
              const outcome = calculateOutcome(matchingGame, {
                market: "TOTAL",
                side: sideUpper,
                line: line,
              });
              // CANONICAL bet size — see ML grader above for full notes.
              // AGS-U v9: tracked iff hard-muted (units=0), never by tier.
              const units = sideData.finalUnits
                ?? sideData.v8_agsUnitsApplied
                ?? sideData.peak?.units
                ?? sideData.lock?.units
                ?? 0;
              const odds = lockedBetOdds(sideData);
              const isTracked = !units;
              const profit = isTracked ? 0 :
                calculateProfit(outcome, odds, units);

              updates[`sides.${side}.status`] = "COMPLETED";
              updates[`sides.${side}.result.outcome`] = outcome;
              updates[`sides.${side}.result.profit`] =
                parseFloat(profit.toFixed(2));
              updates[`sides.${side}.result.tracked`] = isTracked;
              updates[`sides.${side}.result.gradedAt`] =
                admin.firestore.FieldValue.serverTimestamp();

              const betOddsForCLV = lockedBetOdds(sideData);
              const closeOdds = sideData.closingOdds;
              if (betOddsForCLV && closeOdds) {
                const lockProb = impliedProbability(betOddsForCLV);
                const closeProb = impliedProbability(closeOdds);
                if (lockProb != null && closeProb != null) {
                  updates[`sides.${side}.result.clv`] =
                    +(closeProb - lockProb).toFixed(4);
                }
              }
              totalGraded++;
              logger.info(
                  `🔒 ${sport} TOTAL: ${side === "over" ? "Over" : "Under"} ` +
                  `${line} ${odds} (${units}u) → ${outcome}`,
              );
            }

            for (const [side, sideData] of Object.entries(pick.sides)) {
              if (sideData.status !== "COMPLETED" &&
                !updates[`sides.${side}.status`]) {
                allSidesGraded = false;
              }
            }
            if (allSidesGraded) updates["status"] = "COMPLETED";
            await sfDoc.ref.update(updates);
          }
        }
        logger.info(`Sharp Flow: Graded ${totalGraded} total picks`);
      }
    } catch (totalError) {
      logger.error("Error grading total picks:", totalError);
    }

    // ─── Grade MLB Model Picks (mlb_bets collection) ──────────────────
    try {
      const mlbBetsSnapshot = await admin.firestore()
          .collection("mlb_bets")
          .where("status", "==", "PENDING")
          .get();

      if (!mlbBetsSnapshot.empty) {
        // Fetch MLB finals if not already fetched
        let mlbFinals = mlbFinalGames;
        if (mlbFinals.length === 0) {
          mlbFinals = await fetchMLBFinalGames();
          logger.info(
              `ESPN MLB API (for mlb_bets): ${mlbFinals.length} final games`,
          );
        }

        logger.info(
            `Found ${mlbBetsSnapshot.size} pending MLB model picks`,
        );
        let mlbBetsGraded = 0;

        for (const betDoc of mlbBetsSnapshot.docs) {
          const pick = betDoc.data();

          // Skip evaluations (non-bets)
          if (pick.type === "EVALUATION" || !pick.isLocked) continue;

          // Skip if game hasn't started yet
          const ct = pick.game?.commenceTime;
          if (ct) {
            const gameStart = new Date(ct).getTime();
            if (gameStart > Date.now()) continue;
          }

          const awayCode = pick.game?.awayCode ||
            pick.bet?.pickCode; // fallback
          const homeCode = pick.game?.homeCode;
          if (!awayCode || !homeCode) continue;

          // Match by team codes
          let matchingGame = mlbFinals.find(
              (g) => g.awayCode === awayCode && g.homeCode === homeCode,
          );

          // Fallback: fuzzy match on display names
          if (!matchingGame) {
            for (const g of mlbFinals) {
              if (teamNamesMatch(pick.game?.awayTeam, g.awayTeam) &&
                  teamNamesMatch(pick.game?.homeTeam, g.homeTeam)) {
                matchingGame = g;
                break;
              }
            }
          }

          if (!matchingGame) continue;

          const winner = matchingGame.awayScore > matchingGame.homeScore ?
            "away" : "home";
          const betSide = (pick.bet?.side || "").toUpperCase();
          const outcome = calculateOutcome(matchingGame, {
            market: "MONEYLINE",
            side: betSide === "AWAY" ? "AWAY" : "HOME",
          });
          const units = pick.bet?.units || 1;
          const odds = pick.bet?.odds || 0;
          const profit = calculateProfit(outcome, odds, units);

          await betDoc.ref.update({
            "result.awayScore": matchingGame.awayScore,
            "result.homeScore": matchingGame.homeScore,
            "result.totalScore":
              matchingGame.awayScore + matchingGame.homeScore,
            "result.winner": winner,
            "result.outcome": outcome,
            "result.profit": parseFloat(profit.toFixed(2)),
            "result.units": units,
            "result.fetched": true,
            "result.fetchedAt":
              admin.firestore.FieldValue.serverTimestamp(),
            "result.source": "ESPN_MLB_API",
            "status": "COMPLETED",
          });

          mlbBetsGraded++;
          const pickTeam = pick.bet?.pick || pick.bet?.pickCode || betSide;
          logger.info(
              `⚾ MLB Model: ${pickTeam} ML ${odds} (${units}u) → ` +
              `${outcome} (${profit >= 0 ? "+" : ""}` +
              `${profit.toFixed(2)}u)`,
          );
        }

        logger.info(`MLB Model: Graded ${mlbBetsGraded} picks`);
      }
    } catch (mlbBetsError) {
      logger.error("Error grading MLB model picks:", mlbBetsError);
    }

    return null;
  } catch (error) {
    logger.error("Error updating bet results:", error);
    return null;
  }
});

/**
 * Manual trigger endpoint
 */
exports.triggerBetUpdate = onRequest(async (request, response) => {
  logger.info("Manual bet update triggered");

  try {
    await exports.updateBetResults.run({});
    response.send("Bet results updated successfully!");
  } catch (error) {
    logger.error("Error in manual bet trigger:", error);
    response.status(500).send("Error updating bet results");
  }
});

/**
 * Helper: Calculate outcome (WIN/LOSS/PUSH)
 */
function calculateOutcome(game, bet) {
  const totalScore = game.awayScore + game.homeScore;
  // SOC knockout: a game that went to extra time / penalties (wentBeyond90,
  // only ever set for World Cup games) was level at 90 minutes, which is what
  // Polymarket's 3-way market settles on — so treat it as a draw for the
  // moneyline regardless of ESPN's ET-inflated score.
  const awayWin = game.wentBeyond90 ? false : game.awayScore > game.homeScore;
  const homeWin = game.wentBeyond90 ? false : game.homeScore > game.awayScore;

  switch (bet.market) {
    case "TOTAL":
      if (bet.side === "OVER") {
        if (totalScore > bet.line) return "WIN";
        if (totalScore < bet.line) return "LOSS";
        return "PUSH";
      } else {
        if (totalScore < bet.line) return "WIN";
        if (totalScore > bet.line) return "LOSS";
        return "PUSH";
      }

    case "MONEYLINE":
      // 3-way soccer support: DRAW is its own side; team sides lose on draws
      // (already the behavior here — a tie grades LOSS for HOME and AWAY).
      if (bet.side === "DRAW") {
        return (!awayWin && !homeWin) ? "WIN" : "LOSS";
      }
      if (bet.side === "HOME") {
        return homeWin ? "WIN" : "LOSS";
      } else {
        return awayWin ? "WIN" : "LOSS";
      }

    case "PUCK_LINE":
    case "PUCKLINE": {
      const spread = bet.line || 1.5;
      if (bet.side === "HOME") {
        const adjusted = (game.homeScore - game.awayScore) + spread;
        if (adjusted > 0) return "WIN";
        if (adjusted < 0) return "LOSS";
        return "PUSH";
      } else {
        const adjusted = (game.awayScore - game.homeScore) + spread;
        if (adjusted > 0) return "WIN";
        if (adjusted < 0) return "LOSS";
        return "PUSH";
      }
    }

    default:
      logger.warn(`Unknown market type: ${bet.market}`);
      return null;
  }
}

/**
 * Helper: Calculate profit in units
 * @param {string} outcome - WIN, LOSS, or PUSH
 * @param {number} odds - American odds
 * @param {number} units - Actual units staked (from dynamicUnits)
 */
function calculateProfit(outcome, odds, units = 1) {
  if (outcome === "PUSH") return 0;
  if (outcome === "LOSS") return -units;  // Lose actual units staked

  // WIN: Calculate profit based on actual units staked
  if (odds < 0) {
    // Favorite: profit = units * (100 / |odds|)
    return units * (100 / Math.abs(odds));
  } else {
    // Underdog: profit = units * (odds / 100)
    return units * (odds / 100);
  }
}

