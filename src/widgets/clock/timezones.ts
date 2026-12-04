type ClockLanguage = 'zh-CN' | 'en';

const chineseCities: Readonly<Record<string, string>> = {
  UTC: '协调世界时',
  'Asia/Shanghai': '上海',
  'Asia/Hong_Kong': '香港',
  'Asia/Taipei': '台北',
  'Asia/Tokyo': '东京',
  'Asia/Seoul': '首尔',
  'Asia/Singapore': '新加坡',
  'Asia/Bangkok': '曼谷',
  'Asia/Jakarta': '雅加达',
  'Asia/Kuala_Lumpur': '吉隆坡',
  'Asia/Kolkata': '加尔各答',
  'Asia/Calcutta': '加尔各答',
  'Asia/Dubai': '迪拜',
  'Asia/Manila': '马尼拉',
  'Europe/London': '伦敦',
  'Europe/Paris': '巴黎',
  'Europe/Berlin': '柏林',
  'Europe/Rome': '罗马',
  'Europe/Madrid': '马德里',
  'Europe/Amsterdam': '阿姆斯特丹',
  'Europe/Moscow': '莫斯科',
  'America/New_York': '纽约',
  'America/Chicago': '芝加哥',
  'America/Denver': '丹佛',
  'America/Los_Angeles': '洛杉矶',
  'America/Vancouver': '温哥华',
  'America/Toronto': '多伦多',
  'America/Mexico_City': '墨西哥城',
  'America/Sao_Paulo': '圣保罗',
  'Pacific/Honolulu': '檀香山',
  'Pacific/Auckland': '奥克兰',
  'Australia/Sydney': '悉尼',
  'Australia/Melbourne': '墨尔本',
  'Australia/Perth': '珀斯',
  'Africa/Cairo': '开罗',
  'Africa/Johannesburg': '约翰内斯堡',
};

const fallbackZones = [
  'Asia/Shanghai',
  'Asia/Tokyo',
  'Asia/Singapore',
  'Europe/London',
  'Europe/Paris',
  'America/New_York',
  'America/Los_Angeles',
  'Australia/Sydney',
];

export interface ClockTimeZoneOption {
  value: string;
  label: string;
  searchText: string;
}

export function resolveClockTimeZone(timeZone: string): string {
  return timeZone === 'local'
    ? new Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
    : timeZone;
}

function cityName(timeZone: string, language: ClockLanguage): string {
  return (
    (language === 'zh-CN' ? chineseCities[timeZone] : undefined) ??
    timeZone.split('/').at(-1)!.replaceAll('_', ' ')
  );
}

export function getClockTimeZoneLabel(timeZone: string, language: ClockLanguage): string {
  const city = cityName(resolveClockTimeZone(timeZone), language);
  return timeZone === 'local' ? `${language === 'en' ? 'Local' : '本地'} · ${city}` : city;
}

export function getClockTimeZoneOptions(
  language: ClockLanguage,
  selected = 'local',
  available: readonly string[] = typeof Intl.supportedValuesOf === 'function'
    ? Intl.supportedValuesOf('timeZone')
    : fallbackZones,
): ClockTimeZoneOption[] {
  const zones = [...new Set(['UTC', selected, ...available].filter((zone) => zone !== 'local'))];
  const options = zones.map((value) => {
    const city = cityName(value, language);
    const label = city === value ? value : `${city} · ${value.replaceAll('_', ' ')}`;
    return {
      value,
      label,
      searchText: `${label} ${value} ${chineseCities[value] ?? ''} ${
        value === 'Asia/Shanghai' ? '北京 Beijing 中国 China' : ''
      } ${['Asia/Kolkata', 'Asia/Calcutta'].includes(value) ? '新德里 New Delhi 孟买 Mumbai' : ''}`,
    };
  });
  options.sort((first, second) => first.label.localeCompare(second.label, language));
  const localZone = resolveClockTimeZone('local');
  const localLabel = `${language === 'en' ? 'Device time zone' : '设备时区'} · ${cityName(localZone, language)} (${localZone})`;
  return [
    { value: 'local', label: localLabel, searchText: `local 本地 ${localLabel}` },
    ...options,
  ];
}

export function filterClockTimeZones(
  options: readonly ClockTimeZoneOption[],
  query: string,
): ClockTimeZoneOption[] {
  const normalize = (text: string) =>
    text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[_/]/g, ' ');
  const words = normalize(query).trim().split(/\s+/).filter(Boolean);
  return options.filter((option) => {
    const text = normalize(option.searchText);
    return words.every((word) => text.includes(word));
  });
}
