# Sanity check: mean ranks of profiles by generation intent

This is not a quality metric: the profile type is the generator's intent (data/profiles_meta.jsonl), not a relevance label. Rank 1 is the best, out of 360 profiles. "Strong", "near" and "adjacent" are the profiles generated for this vacancy (3, 2 and 2); "paraphrase" is a strong candidate who does not name the required skills the way the vacancy does; "lexical trap" (lexical_trap) is another role with many words shared with the vacancy but without the key competence (1 each); "background" is all 90 background profiles. Vacancy categories are quoted from the data, partly in Russian.

## backend_deterministic_v1

| Vacancy | Category | Grade | Strong | Near | Paraphrase | Lexical trap | Adjacent | Background |
|---|---|---|---:|---:|---:|---:|---:|---:|
| v01 | Backend Python | junior | 3.3 | 5.5 | 70.0 | 3.0 | 17.5 | 233.3 |
| v02 | Backend Python | senior | 13.3 | 4.5 | 167.0 | 1.0 | 103.0 | 228.3 |
| v03 | Backend Java | middle | 15.3 | 24.0 | 66.0 | 4.0 | 54.0 | 228.6 |
| v04 | Backend Go | middle | 3.0 | 6.0 | 69.0 | 1.0 | 29.0 | 224.9 |
| v05 | Backend C#/.NET | junior | 23.0 | 27.5 | 134.0 | 1.0 | 96.0 | 230.6 |
| v06 | Frontend React | junior | 7.7 | 8.0 | 24.0 | 22.0 | 26.0 | 188.6 |
| v07 | Frontend React | senior | 2.0 | 4.5 | 6.0 | 25.0 | 25.0 | 219.1 |
| v08 | Fullstack Node.js | middle | 3.0 | 6.0 | 39.0 | 1.0 | 19.5 | 202.1 |
| v09 | iOS | middle | 4.7 | 3.5 | 58.0 | 2.0 | 82.5 | 189.1 |
| v10 | Android | junior | 5.7 | 8.0 | 82.0 | 7.0 | 35.5 | 213.7 |
| v11 | DevOps | senior | 2.3 | 4.0 | 22.0 | 17.0 | 13.5 | 164.5 |
| v12 | QA automation | middle | 5.0 | 2.5 | 93.0 | 2.0 | 19.5 | 230.4 |
| v13 | Data analyst | junior | 30.3 | 14.0 | 181.0 | 76.0 | 51.0 | 231.7 |
| v14 | Data analyst | senior | 2.7 | 5.0 | 76.0 | 107.0 | 47.5 | 231.6 |
| v15 | Data scientist | middle | 4.3 | 6.5 | 38.0 | 16.0 | 36.5 | 230.7 |
| v16 | Data scientist / ML | senior | 2.7 | 5.0 | 45.0 | 4.0 | 12.0 | 221.0 |
| v17 | Data engineer | middle | 4.7 | 5.0 | 70.0 | 63.0 | 36.0 | 225.3 |
| v18 | Product manager | senior | 2.0 | 9.5 | 11.0 | 33.0 | 74.5 | 197.6 |
| v19 | Системный аналитик | middle | 8.3 | 2.0 | 154.0 | 5.0 | 98.0 | 218.5 |
| v20 | 1C-разработчик | junior | 4.7 | 2.0 | 30.0 | 6.0 | 80.0 | 219.9 |
| v21 | Финансовый аналитик | junior | 5.0 | 11.0 | 49.0 | 35.0 | 78.5 | 216.2 |
| v22 | Финансовый аналитик | senior | 5.7 | 2.0 | 38.0 | 4.0 | 52.0 | 198.0 |
| v23 | FP&A | middle | 21.7 | 6.5 | 111.0 | 17.0 | 93.5 | 206.4 |
| v24 | Бухгалтер | middle | 4.7 | 11.5 | 23.0 | 1.0 | 81.5 | 182.8 |
| v25 | Аудитор | junior | 4.3 | 11.0 | 17.0 | 26.0 | 29.5 | 180.5 |
| v26 | Риск-менеджер | middle | 48.0 | 22.0 | 51.0 | 1.0 | 86.0 | 190.6 |
| v27 | Кредитный аналитик | junior | 3.0 | 15.0 | 10.0 | 36.0 | 19.5 | 177.8 |
| v28 | Инвестиционный аналитик | senior | 3.3 | 4.0 | 9.0 | 6.0 | 13.5 | 187.9 |
| v29 | AML/комплаенс | middle | 2.0 | 5.0 | 8.0 | 9.0 | 37.5 | 172.8 |
| v30 | Аналитик в финтехе | senior | 2.3 | 21.5 | 53.0 | 5.0 | 44.5 | 227.0 |
| **all** | | | **8.3** | **8.8** | **60.1** | **17.9** | **49.8** | **209.0** |

Vacancies where the strong profiles rank below 20 on average: 4:
- v26 (Риск-менеджер, middle): mean rank 48.0
- v13 (Data analyst, junior): mean rank 30.3
- v05 (Backend C#/.NET, junior): mean rank 23.0
- v23 (FP&A, middle): mean rank 21.7
