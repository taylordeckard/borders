// Bodies of water players can sail on, and the countries that touch them.
// Checked by hand against Natural Earth's marine areas. Two rules:
//  - Open seas belong to their ocean (`in`), so either name is accepted.
//  - Enclosed seas (Mediterranean, Baltic, Black, Caspian, Red, Persian Gulf) stand alone.
// Close calls are included, because a wrong guess costs a strike.
// Only waters shared by at least two countries are listed.
const w = (id, name, countries, { in: parent, aliases = [] } = {}) => ({ id, name, aliases, parent, countries: countries.split(' ').filter(Boolean) });

const list = [
  w('atlantic', 'Atlantic Ocean', 'US CA BS CU HT DO AG KN DM LC VC GD BB TT VE GY SR BR UY AR CL IS GB IE FR ES PT MA EH MR SN GM GW GN SL LR CI GH TG BJ NG CM GQ GA ST CG CD AO NA ZA CV', { aliases: ['North Atlantic', 'South Atlantic'] }),
  w('caribbean', 'Caribbean Sea', 'MX BZ GT HN NI CR PA CO VE CU JM HT DO KN AG DM LC VC GD BB TT', { in: 'atlantic' }),
  w('gulf-of-mexico', 'Gulf of Mexico', 'US MX CU', { in: 'atlantic', aliases: ['Gulf of America'] }),
  w('north-sea', 'North Sea', 'GB NO SE DK DE NL BE FR', { in: 'atlantic' }),
  w('norwegian-sea', 'Norwegian Sea', 'NO IS GB', { in: 'atlantic' }),
  w('irish-sea', 'Irish Sea', 'IE GB', { in: 'atlantic' }),
  w('english-channel', 'English Channel', 'GB FR', { in: 'atlantic', aliases: ['La Manche', 'The Channel'] }),
  w('biscay', 'Bay of Biscay', 'FR ES', { in: 'atlantic' }),
  w('gulf-of-guinea', 'Gulf of Guinea', 'LR CI GH TG BJ NG CM GQ GA ST', { in: 'atlantic' }),

  w('mediterranean', 'Mediterranean Sea', 'ES FR MC IT MT GR TR CY SY LB IL PS EG LY TN DZ MA'),
  w('adriatic', 'Adriatic Sea', 'IT SI HR BA ME AL GR', { in: 'mediterranean' }),
  w('aegean', 'Aegean Sea', 'GR TR', { in: 'mediterranean' }),
  w('baltic', 'Baltic Sea', 'DK DE PL LT LV EE RU FI SE'),
  w('black', 'Black Sea', 'BG RO UA RU GE TR'),
  w('caspian', 'Caspian Sea', 'RU KZ TM IR AZ'),
  w('red', 'Red Sea', 'EG SD ER DJ SA YE IL JO'),
  w('persian-gulf', 'Persian Gulf', 'IR IQ KW SA BH QA AE OM', { aliases: ['Arabian Gulf', 'The Gulf'] }),

  w('indian', 'Indian Ocean', 'ZA MZ TZ KE SO MG KM SC MU IN LK MV ID AU TL'),
  w('mozambique-channel', 'Mozambique Channel', 'MZ MG KM', { in: 'indian' }),
  w('arabian', 'Arabian Sea', 'SO YE OM IR PK IN MV', { in: 'indian' }),
  w('gulf-of-aden', 'Gulf of Aden', 'YE SO DJ', { in: 'indian' }),
  w('gulf-of-oman', 'Gulf of Oman', 'IR PK OM AE', { in: 'indian' }),
  w('bengal', 'Bay of Bengal', 'IN BD MM LK ID', { in: 'indian' }),
  w('andaman', 'Andaman Sea', 'MM TH MY ID IN', { in: 'indian' }),
  w('timor', 'Timor Sea', 'AU ID TL', { in: 'indian' }),

  w('pacific', 'Pacific Ocean', 'US CA MX GT SV HN NI CR PA CO EC PE CL RU JP TW PH ID PG SB VU FJ WS TO TV KI NR MH FM PW NZ AU', { aliases: ['North Pacific', 'South Pacific'] }),
  w('south-china', 'South China Sea', 'CN TW PH VN MY BN SG ID', { in: 'pacific' }),
  w('gulf-of-thailand', 'Gulf of Thailand', 'TH KH VN MY', { in: 'south-china' }),
  w('east-china', 'East China Sea', 'CN JP KR TW', { in: 'pacific' }),
  w('yellow', 'Yellow Sea', 'CN KP KR', { in: 'pacific' }),
  w('japan-sea', 'Sea of Japan', 'JP RU KP KR', { in: 'pacific', aliases: ['East Sea', 'Japan Sea'] }),
  w('okhotsk', 'Sea of Okhotsk', 'RU JP', { in: 'pacific' }),
  w('bering', 'Bering Sea', 'US RU', { in: 'pacific' }),
  w('philippine-sea', 'Philippine Sea', 'PH JP TW PW FM ID', { in: 'pacific' }),
  w('celebes', 'Celebes Sea', 'PH ID MY', { in: 'pacific', aliases: ['Sulawesi Sea'] }),
  w('sulu', 'Sulu Sea', 'PH MY', { in: 'pacific' }),
  w('arafura', 'Arafura Sea', 'AU ID PG', { in: 'pacific' }),
  w('coral', 'Coral Sea', 'AU PG SB VU', { in: 'pacific' }),
  w('solomon-sea', 'Solomon Sea', 'PG SB', { in: 'pacific' }),
  w('tasman', 'Tasman Sea', 'AU NZ', { in: 'pacific' }),

  w('arctic', 'Arctic Ocean', 'RU NO CA US IS'),
  w('barents', 'Barents Sea', 'NO RU', { in: 'arctic' }),
];

const byId = new Map(list.map((x) => [x.id, { ...x, countries: new Set(x.countries) }]));
for (const { id, countries } of list) {
  for (let p = byId.get(byId.get(id).parent); p; p = byId.get(p.parent)) for (const c of countries) p.countries.add(c);
}
export const waters = [...byId.values()].map(({ id, name, aliases, countries }) => ({
  id, name, countries: [...countries].sort(),
  // "Atlantic" and "Caspian" are as good as the full names.
  aliases: [...aliases, ...(/ (Ocean|Sea)$/.test(name) ? [name.replace(/ (Ocean|Sea)$/, '')] : [])],
}));
