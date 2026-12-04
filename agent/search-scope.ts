// ISO 3166-1 alpha-2 assignments (IANA tzdb iso3166.tab). Regional buckets such as EU are absent.
const COUNTRY_CODES = new Set(`
  AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ
  BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR
  CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR
  GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU
  ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ
  LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ
  MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF
  PG PH PK PL PM PN PR PS PT PW QA RE RO RS RU RW SA SB SC SD SE SG SH SI
  SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TL TM TN TO TR
  TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW
`.trim().split(/\s+/));

export function countryCode(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const code = value.trim();
  if (!/^[a-z]{2}$/i.test(code)) return undefined;
  const upper = code.toUpperCase();
  if (upper === "UK") return "GB"; // Older tender files use UK in their country field.
  return COUNTRY_CODES.has(upper) ? upper : undefined;
}

/** The optional first line of the contracts section is the only hard country preference. */
export function searchCountryAllowlist(profile: string): string[] {
  const line = profile.match(/^## +contracts[ \t]*\r?\n(?:[ \t]*\r?\n)*Country allowlist:[ \t]*([^\r\n]*)/im)?.[1];
  if (!line) return [];
  const codes = new Set<string>();
  for (const token of line.split(",")) {
    const code = countryCode(token);
    if (!code) return []; // A partial list could exclude countries the user intended to allow.
    codes.add(code);
  }
  return [...codes];
}
