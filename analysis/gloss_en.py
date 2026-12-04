"""English glosses for Russian tokens and skill names quoted in results/examples.md.

Keys are written as the report shows them: v1 tokens after the engine's own
tokenizer (lower case, Russian words cut to a stem by its stemmer, some with a
display name such as "Аудит") and skill names from prep/profile_catalog.js.
"stem" marks a token that the v1 stemmer cut short. analysis/evaluate.py stops
if a Russian term in the report has no entry here.
"""

GLOSS = {
    "backend-разработчик": "backend developer",
    "com-порт": "COM port",
    "Аудит": "audit",
    "Финансы": "finance",
    "анализ": "analysis",
    "базе": "database, as in 'in the database'",
    "бумаг": "papers, as in securities",
    "голосов": "voice, stem",
    "данн": "data, stem",
    "датчиков": "sensors",
    "до": "up to",
    "инструменты": "tools",
    "клиента": "client",
    "клиентов": "clients",
    "команд": "commands or teams",
    "локальной": "local",
    "многопоточность": "multithreading",
    "мониторинг": "monitoring",
    "отчет": "report",
    "отчёт": "report",
    "партнёра": "partner",
    "под": "for, as in 'for Windows'",
    "прилож": "application, stem",
    "продуктов": "products",
    "протоколов": "protocols, logs",
    "профессиональ": "professional, stem",
    "работа": "work",
    "рабоч": "working, stem",
    "риск": "risk",
    "риск-менеджер": "risk manager",
    "рынка": "market",
    "событ": "event, stem",
    "стек": "stack",
    "стенде": "test bench",
    "технологии": "technologies",
    "тренировок": "training sessions",
    "участ": "participant, stem",
    "финансов": "financial",
    "ценн": "valuable, stem; with «бумаг»: securities",
}
