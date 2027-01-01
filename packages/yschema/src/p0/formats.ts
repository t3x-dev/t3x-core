/**
 * The named formats that T3X checks. JSON Schema names come first and keep their exact meaning
 * (RFC 3339, 5321, 1123, 2673, 4291, 3986 and 4122). Where JSON Schema has no name, the name
 * comes from the OpenAPI format registry, GraphQL Scalars, Frictionless or Pydantic, and only
 * then from T3X. As in JSON Schema, a format says nothing about a value that is not text, and an
 * unknown format is not an error.
 */
export interface SchemaFormat {
  label: string;
  category: 'datetime' | 'number' | 'people' | 'web' | 'code';
  example: string;
  /** Whether the text fits. Plain code only: the same answer on every computer. */
  test: (text: string) => boolean;
}

const matches = (pattern: RegExp) => (text: string) => pattern.test(text);

function isDate(text: string) {
  const parts = /^(\d{4})-(\d\d)-(\d\d)$/.exec(text);
  if (!parts) return false;
  const [year, month, day] = parts.slice(1).map(Number);
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return month >= 1 && month <= 12 && day >= 1 && day <= days[month - 1];
}
// RFC 3339 allows second 60 for a leap second, which only comes at 23:59 in UTC.
const CLOCK = '([01]\\d|2[0-3]):[0-5]\\d:([0-5]\\d|60)(\\.\\d+)?';
const OFFSET = '([Zz]|[+-]([01]\\d|2[0-3]):[0-5]\\d)';
const isLocalTime = matches(new RegExp(`^${CLOCK}$`));
const TIME_RE = new RegExp(`^${CLOCK}${OFFSET}$`);
function isTime(text: string) {
  if (!TIME_RE.test(text)) return false;
  if (text.slice(6, 8) !== '60') return true;
  const minutes = (clock: string) => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5));
  const offset = /([+-])(\d\d:\d\d)$/.exec(text);
  const ahead = offset ? minutes(offset[2]) * (offset[1] === '+' ? 1 : -1) : 0;
  return (minutes(text) - ahead + 1440) % 1440 === 1439;
}

const HOST_LABEL = '[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?';
const HOST_RE = new RegExp(`^${HOST_LABEL}(\\.${HOST_LABEL})*$`);
const isHost = (text: string) => text.length <= 253 && HOST_RE.test(text);
const IPV4 = '((25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)(\\.(?!$)|$)){4}';
const isIpv4 = matches(new RegExp(`^${IPV4}$`));

function isIpv6(text: string) {
  const halves = text.split('::');
  if (halves.length > 2) return false;
  const groups = halves.flatMap((half) => (half === '' ? [] : half.split(':')));
  const last = groups.at(-1);
  // The last two groups can be written as an IPv4 address.
  const mixed = last?.includes('.') && !text.endsWith(':') ? 1 : 0;
  if (mixed && !isIpv4(last!)) return false;
  const size = groups.length + mixed;
  return (
    groups.slice(0, groups.length - mixed).every((group) => /^[0-9a-f]{1,4}$/i.test(group)) &&
    (halves.length === 2 ? size <= 7 : size === 8)
  );
}

/** RFC 5321 also allows a name in quotes, and the address of a computer in square brackets. */
function isEmail(text: string) {
  const at = text.lastIndexOf('@');
  const name = text.slice(0, at);
  const host = text.slice(at + 1);
  const address = /^\[(ipv6:)?(.+)\]$/i.exec(host);
  return (
    at > 0 &&
    name.length <= 64 &&
    (/^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/.test(name) ||
      /^"([ !#-[\]-~]|\\[ -~])*"$/.test(name)) &&
    (address ? (address[1] ? isIpv6 : isIpv4)(address[2]) : isHost(host))
  );
}

/** A scheme, then only the characters of RFC 3986. A web address also needs a host. */
function isUri(text: string) {
  if (!/^[a-z][a-z0-9+.-]*:([a-z0-9\-._~:/?#[\]@!$&'()*+,;=]|%[0-9a-f]{2})+$/i.test(text))
    return false;
  const authority = /^[^:]+:\/\/([^/?#]*)/.exec(text)?.[1];
  if (/^https?:/i.test(text) && !authority) return false;
  if (authority === undefined) return !/[[\]]/.test(text);
  const parts = /^([^@[\]]*@)?(\[([^[\]]+)\]|[^:@[\]]*)(:\d*)?$/.exec(authority);
  if (!parts || /[[\]]/.test(text.slice(text.indexOf(authority) + authority.length))) return false;
  return parts[3] === undefined || isIpv6(parts[3]) || /^v[0-9a-f]+\..+$/i.test(parts[3]);
}

// ISO 4217, the currencies and funds in use. A fixed list gives the same answer everywhere.
const CURRENCIES = new Set(
  (
    'AED AFN ALL AMD AOA ARS AUD AWG AZN BAM BBD BDT BGN BHD BIF BMD BND BOB BOV BRL BSD BTN BWP ' +
    'BYN BZD CAD CDF CHE CHF CHW CLF CLP CNY COP COU CRC CUP CVE CZK DJF DKK DOP DZD EGP ERN ETB ' +
    'EUR FJD FKP GBP GEL GHS GIP GMD GNF GTQ GYD HKD HNL HTG HUF IDR ILS INR IQD IRR ISK JMD JOD ' +
    'JPY KES KGS KHR KMF KPW KRW KWD KYD KZT LAK LBP LKR LRD LSL LYD MAD MDL MGA MKD MMK MNT MOP ' +
    'MRU MUR MVR MWK MXN MXV MYR MZN NAD NGN NIO NOK NPR NZD OMR PAB PEN PGK PHP PKR PLN PYG QAR ' +
    'RON RSD RUB RWF SAR SBD SCR SDG SEK SGD SHP SLE SOS SRD SSP STN SVC SYP SZL THB TJS TMT TND ' +
    'TOP TRY TTD TWD TZS UAH UGX USD USN UYI UYU UYW UZS VED VES VND VUV WST XAF XCD XCG XOF XPF ' +
    'YER ZAR ZMW ZWG'
  ).split(' ')
);
const DECIMAL = '-?(0|[1-9]\\d*)(\\.\\d+)?';
const MONEY_RE = new RegExp(`^${DECIMAL} ([A-Z]{3})$`);
const isCurrency = (text: string) => CURRENCIES.has(text);

const format = (
  category: SchemaFormat['category'],
  label: string,
  example: string,
  test: SchemaFormat['test']
): SchemaFormat => ({ category, label, example, test });

export const SCHEMA_FORMATS: Readonly<Record<string, SchemaFormat>> = {
  // JSON Schema
  date: format('datetime', 'Date', '2027-04-10', isDate),
  'date-time': format(
    'datetime',
    'Date and time',
    '2027-04-10T09:30:00+09:00',
    (text) => /^.{10}[Tt]/.test(text) && isDate(text.slice(0, 10)) && isTime(text.slice(11))
  ),
  time: format('datetime', 'Time with offset', '15:00:00+09:00', isTime),
  duration: format(
    'datetime',
    'Duration',
    'PT1H30M',
    matches(
      /^P(\d+W|(?=[\dT])(\d+Y(\d+M(\d+D)?)?|\d+M(\d+D)?|\d+D)?(T(?=\d)(\d+H(\d+M(\d+S)?)?|\d+M(\d+S)?|\d+S))?)$/
    )
  ),
  email: format('people', 'Email', 'mia@example.com', isEmail),
  uri: format('web', 'Web address', 'https://example.com/plan', isUri),
  hostname: format('web', 'Domain', 'example.com', isHost),
  ipv4: format('web', 'IPv4 address', '192.0.2.10', isIpv4),
  ipv6: format('web', 'IPv6 address', '2001:db8::1', isIpv6),
  uuid: format(
    'code',
    'UUID',
    '0f6d2c11-4a7e-4a1d-9b3f-8c5e2a7d1b40',
    matches(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i)
  ),
  // OpenAPI format registry
  'time-local': format('datetime', 'Time', '15:00:00', isLocalTime),
  decimal: format('number', 'Exact number', '0.10', matches(new RegExp(`^${DECIMAL}$`))),
  // Frictionless
  yearmonth: format('datetime', 'Month', '2027-04', matches(/^\d{4}-(0[1-9]|1[0-2])$/)),
  // GraphQL Scalars
  'phone-number': format('people', 'Phone', '+61255500123', matches(/^\+[1-9]\d{6,14}$/)),
  currency: format('code', 'Currency', 'JPY', isCurrency),
  'hex-color-code': format(
    'web',
    'Color',
    '#15171a',
    matches(/^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i)
  ),
  // Pydantic
  'media-type': format(
    'web',
    'File type',
    'image/png',
    matches(
      /^(application|audio|font|haptics|image|message|model|multipart|text|video)\/[a-z0-9][a-z0-9!#$&^_.+-]*$/i
    )
  ),
  // T3X
  money: format('number', 'Money', '4200.00 AUD', (text) =>
    isCurrency(MONEY_RE.exec(text)?.[3] ?? '')
  ),
};

/** The format with this name, or nothing when T3X does not check it. */
export function schemaFormat(name: unknown): SchemaFormat | undefined {
  return typeof name === 'string' && Object.hasOwn(SCHEMA_FORMATS, name)
    ? SCHEMA_FORMATS[name]
    : undefined;
}
