# Подключение QEZEK к Supabase

Пока `config.js` пустой, QEZEK работает в демо-режиме, и данные хранятся в браузере. Ниже шаги, которые нужно сделать **тебе**: без твоего аккаунта и ключей я не могу создать проект. Займёт около 30–40 минут.

## Шаг 1. Проект Supabase
1. Зарегистрируйся на [supabase.com](https://supabase.com) и нажми **New project**.
2. Придумай надёжный пароль базы и сохрани его в менеджере паролей.
3. Регион выбери ближайший (Frankfurt). Про закон о персональных данных РК читай ниже, в разделе «Перед запуском».
4. Дождись, пока проект создастся (1–2 минуты).

## Шаг 2. База данных
1. Открой **SQL Editor → New query**.
2. Вставь целиком файл `supabase/schema.sql` и нажми **Run**. Должно появиться «Success».
3. Открой **Table Editor** и проверь, что появились таблицы `tenants`, `staff`, `services`, `clients`, `bookings` и другие. У каждой должен стоять значок RLS.

## Шаг 3. Вход
1. Открой **Authentication → Providers → Email**: он должен быть включён.
2. Открой **Authentication → Providers → Email → Allow new users to sign up** и **выключи** эту настройку: регистрироваться самостоятельно нельзя, аккаунты создаёт суперадмин.
3. Владелец барбершопа входит по логину вида `barber_000126`. Внутри это служебный email `barber_000126@shop.qezek.kz`, письма на него не отправляются.
4. Открой **Authentication → URL Configuration** и в **Site URL** укажи адрес сайта (шаг 5).

## Шаг 3а. Суперадминистратор
1. Открой **Authentication → Users → Add user**, укажи свой email и пароль, отметь **Auto Confirm User**.
2. Открой **SQL Editor** и выполни (подставь свой email):
```
insert into platform_admins (user_id) select id from auth.users where email = 'you@example.com';
```
3. Барбершопы сами не регистрируются. Аккаунты создаёшь ты в `super.html` после получения оплаты.

## Шаг 4. Ключи в config.js
1. Открой **Project Settings → API**.
2. Скопируй **Project URL** и ключ **anon public** в `config.js`:
```
supabaseUrl: 'https://xxxx.supabase.co',
supabaseAnonKey: 'eyJ...',
shopUrl: 'https://ВАШ-ДОМЕН/shop/{id}',
manageUrl: 'https://ВАШ-ДОМЕН/book.html#m-{token}'
```
4. Чтобы ссылка в ответе `shop_online_booking` совпадала с твоим доменом, выполни в SQL Editor:
```
alter database postgres set app.shop_url_base = 'https://ВАШ-ДОМЕН/shop/';
```
3. Ключ **service_role** никогда не вставляй в `config.js`: он даёт полный доступ к базе.

## Шаг 5. Хостинг фронтенда — Cloudflare Pages (бесплатно)
Внутри claude.ai страница не может обращаться к внешним серверам, поэтому боевая версия работает на своём хостинге. Рекомендуется Cloudflare Pages: бесплатно, коммерческое использование разрешено, трафик не ограничен. Vercel Hobby для платного SaaS не подходит: он только для некоммерческого использования.
1. Зарегистрируйся на [dash.cloudflare.com](https://dash.cloudflare.com/sign-up).
2. Открой **Workers & Pages → Create → Pages → Connect to Git** и выбери GitHub → репозиторий `qezek`.
3. Framework preset: **None**, Build command: пусто, Build output directory: `/`. Нажми **Save and Deploy**.
4. Через минуту сайт будет по адресу `https://qezek.pages.dev` (или похожему, если имя занято).
5. Маршруты из ТЗ (`/shop/{publicId}` и другие) задаёт файл `_redirects`. Для Vercel то же самое делает `vercel.json`.
6. Ссылки барбершопов строятся от текущего домена автоматически (`config.js`), например `https://qezek.pages.dev/shop/a8f2k9`. Если позже купишь домен `.kz`, подключи его в **Custom domains**: ссылки перейдут на него сами.
7. Каждый `git push` в `main` автоматически обновляет сайт.

## Шаг 5а. Функция создания аккаунтов
Логин и временный пароль создаются через Auth Admin API, поэтому нужна серверная функция:
```
supabase functions deploy qezek-admin
```
Служебный ключ функция берёт из окружения Supabase сама: в браузер он не попадает.

## Шаг 6. Проверка
1. Открой `super.html`, войди своим email и нажми «Добавить барбершоп». Укажи сумму, способ оплаты и период и сохрани логин с паролем.
2. Открой `admin.html`, войди под этим логином, смени пароль и пройди 4 шага настройки, затем нажми «Опубликовать».
3. Открой ссылку записи на телефоне и запишись: запись должна сразу появиться в календаре на компьютере.
4. Попробуй записать два телефона на одно время. Второй получит «Это время только что заняли»: так срабатывает защита в базе.

## Шаг 7. WhatsApp и Telegram (можно позже)
1. Установи [Supabase CLI](https://supabase.com/docs/guides/cli) и выполни `supabase login` и `supabase link`.
2. Разверни функцию: `supabase functions deploy qezek-notify --no-verify-jwt`
3. Задай секреты (они хранятся на сервере, не в браузере):
```
supabase secrets set CRON_SECRET=длинная-случайная-строка PUBLIC_BOOKING_BASE=https://qezek.kz/book.html
supabase secrets set TG_BOT_TOKEN=... TG_WEBHOOK_SECRET=...
supabase secrets set WA_TOKEN=... WA_PHONE_NUMBER_ID=... WA_TEMPLATE_CREATED=booking_created WA_TEMPLATE_REMINDER=booking_reminder
```
4. Включи расширения **pg_cron** и **pg_net** (Database → Extensions) и в SQL Editor выполни:
```
select cron.schedule('qezek-reminders', '*/10 * * * *', $$select public.queue_reminders()$$);
select cron.schedule('qezek-send', '* * * * *', $$select net.http_post(
  url := 'https://xxxx.supabase.co/functions/v1/qezek-notify/process',
  headers := '{"x-cron-secret":"длинная-случайная-строка"}'::jsonb)$$);
```
5. Telegram: создай бота в @BotFather и открой в браузере `https://api.telegram.org/bot<TOKEN>/setWebhook?url=https://xxxx.supabase.co/functions/v1/qezek-notify/telegram&secret_token=<TG_WEBHOOK_SECRET>`
6. WhatsApp: нужен Meta Business, подтверждённый номер и одобренные шаблоны сообщений. Без шаблонов WhatsApp доставит сообщение, только если клиент сам писал тебе в последние 24 часа.
7. В панели QEZEK: **Интеграции → включить канал**.

## Бесплатный тариф Supabase: что учесть
- Бесплатно: база 500 МБ, файлы 1 ГБ, 2 проекта. Проект **засыпает после 7 дней без запросов**: зайди в панель и нажми Restore, либо держи хотя бы одну активность в неделю.
- Фото храни в **Supabase Storage** (1 ГБ бесплатно). Если не хватит — Cloudflare R2: 10 ГБ бесплатно, без оплаты за трафик.
- MinIO не рекомендуется: с декабря 2025 года он в режиме поддержки, официальных сборок нет, и нужен свой сервер.

## Перед запуском: персональные данные
- **Закон РК «О персональных данных и их защите», статья 12** требует хранить персональные данные граждан РК в базе на территории Казахстана. Облачный Supabase размещает данные за рубежом. Для боевого запуска разверни **Supabase self-hosted** (Docker) на казахстанском хостинге или используй PostgreSQL в казахстанском дата-центре. Схема и код от этого не меняются. Перед запуском проконсультируйся с юристом.
- На странице записи клиент даёт согласие на обработку данных (галочка уже есть). Опубликуй политику конфиденциальности и поставь на неё ссылку.
- Режим «только просмотр» и блокировка работают на уровне базы: функции `can_write()` и `has_role()` в политиках RLS.
- Таблицы закрыты RLS. Анонимный посетитель вызывает только функции `public_*`: они не отдают имена и телефоны других клиентов.
- Ссылка управления записью содержит случайный 128-битный токен. Не публикуй такие ссылки и не пиши их в логи.
- Включи **Point-in-Time Recovery** или регулярные бэкапы (Project Settings → Database).
