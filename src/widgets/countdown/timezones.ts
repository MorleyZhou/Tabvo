export function getCountdownZoneLabel(timeZone: string, language: 'zh-CN' | 'en'): string {
  return timeZone === 'local'
    ? `${language === 'en' ? 'Local' : '本地'} · ${new Intl.DateTimeFormat().resolvedOptions().timeZone}`
    : timeZone;
}

/** Preserve aliases already stored even when supportedValuesOf omits them. */
export function getCountdownTimeZones(selected: string, language: 'zh-CN' | 'en') {
  const available =
    typeof Intl.supportedValuesOf === 'function'
      ? Intl.supportedValuesOf('timeZone')
      : ['Asia/Shanghai', 'Asia/Tokyo', 'America/New_York', 'Europe/London', 'Australia/Sydney'];
  const zones = [
    ...new Set(['UTC', selected, ...available].filter((zone) => zone !== 'local')),
  ].sort();
  return [
    { value: 'local', label: getCountdownZoneLabel('local', language) },
    ...zones.map((value) => ({ value, label: value.replaceAll('_', ' ') })),
  ];
}
