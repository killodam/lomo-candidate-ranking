'use strict';

// What is kept from every vacancy text in data/raw_manual/vacancies.txt.
// prep/build_vacancies.js builds data/vacancies.jsonl from this list.
//
// Every entry refers to a line number of the raw file (1-based, as shown by
// any editor):
//   123            keep line 123
//   '120-130'      keep the non-blank lines 120..130
//   { line: 123, keep: ['fragment', ...] }
//                  keep only these verbatim fragments of line 123
//
// The engine text is: title field + kept lines in source order, one per line.
// Nothing is rephrased; only whole lines or sentence-level fragments are kept.
// Blank lines and zero-width spaces (U+200B) are dropped.
//
// Kept: the hh.ru summary line (salary, employment, experience, schedule, work
// format), duties, requirements (including soft skills and tech stack),
// "будет плюсом", the "Ключевые навыки" line, and work-format or salary
// statements found elsewhere (for salary: only a concrete amount or structure,
// or "discussed at interview" when the summary line has no amount).
// Dropped: company, product, project and team descriptions; benefits and
// perks; bonuses and premiums; office addresses; schedule details; hiring
// process; calls to apply; marketing phrases; titles repeated in the body.
//
// The line numbers are valid only for this exact raw file, so its hash is
// pinned here and checked by the build script.

module.exports = {
  rawFile: 'data/raw_manual/vacancies.txt',
  rawSha256: 'faf452606eb105fcaed5215eb63f120b4f4d80111310ee4eb8dce543d93d3adb',
  // Values for data/vacancies_meta.jsonl that the raw file does not have.
  metaOverrides: {
    v21: { published: '2026-10-26', source: 'data/raw_manual/vacancies_old.txt' },
  },
  vacancies: {
    // dropped: project description, perks; kept format line and salary structure
    v01: [9, '13-20', '22-28', 31, '33-46', 50, 52, 57],
    // dropped: company and product description, offer
    v02: [67, 75, '77-110', 124],
    // dropped: application note, marketing, company, team/product description, offer
    v03: [134, '150-185', 192, 196],
    v04: ['206-234'],
    // dropped: repeated title, project description, "кого мы ищем" (repeats tasks), cover-letter note, conditions
    v05: [244, '254-274', 283],
    // dropped: company, conditions (office format kept from line 297), call to apply
    v06: [293, 295, 297, '305-353', 363],
    // dropped: platform and project description, duty summary repeated in the list, offer, address
    v07: [373, '381-408', 413],
    // dropped: company, culture, title repeated, offer, call to apply, note to AI agents
    v08: [432, '458-481', 497],
    // dropped: company description
    v09: [507, '514-534'],
    // dropped: company, perks, premiums; kept salary structure and office-only format
    v10: [546, 550, '552-571', 580, { line: 584, keep: ['только офисный формат работы'] }, 593],
    // dropped: company, "о проекте" header, offer, call to apply (no duties section: line 616 is the role statement)
    v11: [603, '616-652', 670],
    // dropped: company, marketing, offer, office addresses, call to apply
    v12: [680, '689-700',
      { line: 702, keep: ['зарплата: уровень обсуждается индивидуально'] },
      { line: 704, keep: ['выбор формата работы (удалённо, офис, гибрид)'] },
      719],
    // dropped: conditions except the schedule/format line
    v13: ['729-753', 757, 760],
    // dropped: marketing, conditions, metro station
    v14: [770, '773-813', 827],
    // dropped: greeting, team description, perks, call to apply
    v15: [839, '847-862',
      { line: 866, keep: ['У нас можно работать удалённо по РФ. Если хочешь работать в гибридном формате, у нас есть офисы в Москве, Санкт-Петербурге, два классных офиса в Новосибирске.'] },
      871],
    // dropped: company, marketing sentence of line 889, offer
    v16: [881,
      { line: 889, keep: ['Сейчас мы ищем нашего первого Data Scientist. Вам предстоит с нуля развивать направление машинного обучения в нашем продукте.'] },
      891, '893-925', 933, 949],
    // dropped: fixed-term contract note, team description, employer legal entity
    v17: [959, 965, '967-986', 990],
    // dropped: company, role summary repeated in the list, offer, call to apply
    v18: [1000, '1006-1044', { line: 1048, keep: ['Гибрид или удалёнка.'] }],
    // dropped: bank and IT landscape description, offer
    v19: [1069,
      { line: 1071, keep: ['Предстоит работать с проектами по импортозамещению.'] },
      '1073-1093', 1101, 1107],
    // dropped: company, reason for hiring, benefits
    v20: [1117, '1127-1152'],
    // dropped: company, probation, contract, selection stage; kept remote format and salary lines
    v21: [1183,
      { line: 1185, keep: ['Сейчас нам требуется грамотный финансовый менеджер / аналитик в финансовый департамент.'] },
      '1186-1206', 1209, '1211-1212', 1216, 1222],
    // dropped: holding description, title repeated, conditions
    v22: [1232, '1246-1268'],
    // dropped: recruiting agency and client description, perks
    v23: [1278, '1284-1313', 1323],
    // dropped: company and its solutions, conditions except the format line
    v24: [1333, '1346-1359', 1363],
    // dropped: conditions (salary discussion, bonuses, training, office)
    v25: ['1377-1383', '1407-1443'],
    // dropped: offer, bonuses, partner discounts
    v26: ['1453-1467', { line: 1475, keep: ['зарплату - размер обсудим на интервью'] }, 1478],
    // dropped: company, benefits except the 4+1 format line, call to apply
    v27: [1488, 1507, '1514-1533', 1538],
    // dropped: conditions except the format line
    v28: ['1548-1568', 1573, 1578],
    // dropped: company description
    v29: [1588, '1592-1609'],
    // dropped: company, mission, marketing, offer, offices, call to apply
    v30: [1619,
      { line: 1625, keep: ['Вы будете отвечать за создание витрин, дашбордов и метрик, обеспечивающих прозрачность, качество и осмысленность корпоративных данных.'] },
      '1627-1667', 1681, 1689],
  },
};
